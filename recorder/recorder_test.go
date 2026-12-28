package main

import (
	"encoding/json"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

var recorderPath string

func TestMain(m *testing.M) {
	folder, err := os.MkdirTemp("", "recorder")
	if err != nil {
		panic(err)
	}
	recorderPath = filepath.Join(folder, "recorder.exe") // needed on Windows
	if output, err := exec.Command("go", "build", "-o", recorderPath, ".").CombinedOutput(); err != nil {
		panic(string(output))
	}
	code := m.Run()
	os.RemoveAll(folder)
	os.Exit(code)
}

type testProject struct {
	*testing.T
	root string
	home string
}

func newTestProject(t *testing.T) testProject {
	p := testProject{t, t.TempDir(), t.TempDir()}
	p.command("setup", "on-all")
	p.git("init", "-q")
	p.write("a.txt", "original")
	p.write("b.txt", "original")
	p.write(".gitignore", "*.log")
	p.git("add", ".")
	p.git("-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "start")
	return p
}

func (p testProject) git(args ...string) {
	p.Helper()
	if _, err := runGit(p.root, nil, args...); err != nil {
		p.Fatal(err)
	}
}

func (p testProject) write(name, text string) {
	p.Helper()
	if err := os.WriteFile(filepath.Join(p.root, name), []byte(text), 0o644); err != nil {
		p.Error(err)
	}
}

// Runs the recorder the way the extension does
func (p testProject) command(args ...string) []byte {
	p.Helper()
	command := exec.Command(recorderPath, args...)
	command.Env = append(os.Environ(), "AGENT_DIFF_HOME="+p.home)
	output, err := command.Output()
	if err != nil {
		p.Fatal(err)
	}
	return output
}

// Runs the recorder the way Claude Code does
func (p testProject) hook(event, prompt string, tasks ...BackgroundTask) {
	p.Helper()
	p.runHook("", HookInput{event, "session", prompt, p.root, tasks})
}

func (p testProject) hookIn(session, event, prompt string) {
	p.Helper()
	p.runHook("", HookInput{event, session, prompt, p.root, nil})
}

// Sets the folder the session started in
func (p testProject) hookFrom(start, event, prompt string) {
	p.Helper()
	p.runHook(start, HookInput{event, "session", prompt, p.root, nil})
}

func (p testProject) runHook(start string, hook HookInput) {
	p.Helper()
	input, _ := json.Marshal(hook)
	command := exec.Command(recorderPath)
	command.Env = append(os.Environ(), "AGENT_DIFF_HOME="+p.home, "CLAUDE_PROJECT_DIR="+start)
	command.Stdin = strings.NewReader(string(input))

	if output, err := command.CombinedOutput(); err != nil || len(output) > 0 {
		p.Errorf("recorder failed: %v %s", err, output)
	}
	if log, err := os.ReadFile(filepath.Join(p.home, "error.log")); err == nil {
		p.Errorf("recorder logged an error: %s", log)
	}
}

func (p testProject) load() (State, Snapshots) {
	p.Helper()
	project, err := FindProject(p.root)
	if err != nil {
		p.Fatal(err)
	}
	store, err := OpenStore(p.home, project)
	if err != nil {
		p.Fatal(err)
	}
	snapshots, err := OpenSnapshots(store, project)
	if err != nil {
		p.Fatal(err)
	}
	state, err := store.Read()
	if err != nil {
		p.Fatal(err)
	}
	return state, snapshots
}

func (p testProject) expectLastChanges(want ...string) {
	p.Helper()
	state, snapshots := p.load()
	last, exists := state.lastFinished()
	if !exists {
		p.Fatal("no finished prompt")
	}
	p.expectChanges(snapshots, last.Before, last.After, want...)
}

func (p testProject) expectChanges(snapshots Snapshots, before, after TreeID, want ...string) {
	p.Helper()
	files, err := snapshots.ChangedFiles(before, after)
	if err != nil {
		p.Fatal(err)
	}
	var got []string
	for _, file := range files {
		got = append(got, file.Path)
	}
	if !reflect.DeepEqual(got, want) {
		p.Errorf("got changes in %q, want %q", got, want)
	}
}

// Checks what a command would show in the extension
func (p testProject) expectShown(command []string, want ...string) {
	p.Helper()
	var changes Changes
	if err := json.Unmarshal(p.command(command...), &changes); err != nil {
		p.Fatal(err)
	}
	var got []string
	for _, file := range changes.Files {
		got = append(got, file.Status+" "+file.Path)
	}
	if !reflect.DeepEqual(got, want) {
		p.Errorf("got %q, want %q", got, want)
	}
}

func (p testProject) gitFolder() map[string]string {
	p.Helper()
	files := map[string]string{}
	err := filepath.WalkDir(filepath.Join(p.root, ".git"), func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			files[path] = ""
			return err
		}
		data, err := os.ReadFile(path)
		files[path] = string(data)
		return err
	})
	if err != nil {
		p.Fatal(err)
	}
	return files
}

// Combines edited, added and deleted files, and skips ignored ones.
func TestOnePromptIsOneDiff(t *testing.T) {
	p := newTestProject(t)

	p.hook("PreToolUse", "1")
	p.write("a.txt", "first edit")
	p.hook("PreToolUse", "1")
	p.write("a.txt", "second edit")
	p.write("new é.txt", "new")
	p.write("ignored.log", "ignored")
	os.Remove(filepath.Join(p.root, "b.txt"))
	p.hook("Stop", "1")

	p.expectLastChanges("a.txt", "b.txt", "new é.txt")
	state, snapshots := p.load()
	last, _ := state.lastFinished()
	for tree, want := range map[TreeID]string{last.Before: "original", last.After: "second edit"} {
		if got, err := snapshots.ReadFile(tree, "a.txt"); err != nil || string(got) != want {
			t.Errorf("got %q, want %q (%v)", got, want, err)
		}
	}
}

// Compares every file in the git folder before and after a prompt.
func TestSourceControlIsUntouched(t *testing.T) {
	p := newTestProject(t)
	p.write("a.txt", "staged")
	p.git("add", "a.txt")
	p.write("a.txt", "unstaged")
	p.write("untracked.txt", "untracked")
	before := p.gitFolder()

	p.hook("PreToolUse", "1")
	p.write("a.txt", "edited")
	p.hook("Stop", "1")

	if !reflect.DeepEqual(p.gitFolder(), before) {
		t.Error("the git folder changed")
	}
	p.expectLastChanges("a.txt")
}

// Checks the last few prompts, and everything since the last clear.
func TestChangesAddUpAcrossPrompts(t *testing.T) {
	p := newTestProject(t)
	for _, prompt := range []string{"1", "2", "3"} {
		p.hook("PreToolUse", prompt)
		p.write(prompt+".txt", "new")
		p.hook("Stop", prompt)
	}

	// Continues the last prompt without counting it twice
	p.hook("PreToolUse", "3")
	p.write("a.txt", "edited")
	p.hook("Stop", "3")

	p.expectShown([]string{"last", p.root, "1"}, "A 3.txt", "M a.txt")
	p.expectShown([]string{"last", p.root, "2"}, "A 2.txt", "A 3.txt", "M a.txt")
	p.expectShown([]string{"last", p.root, "9"}, "A 1.txt", "A 2.txt", "A 3.txt", "M a.txt")
	p.expectShown([]string{"changes", p.root}, "A 1.txt", "A 2.txt", "A 3.txt", "M a.txt")

	p.command("clear", p.root)
	p.expectShown([]string{"last", p.root, "2"}, "A 2.txt", "A 3.txt", "M a.txt")
}

// Covers a prompt that starts and ends while another one is running.
func TestLastPromptsCanOverlap(t *testing.T) {
	p := newTestProject(t)
	p.hookIn("long", "PreToolUse", "1")
	p.write("a.txt", "edited")
	p.hookIn("short", "PreToolUse", "2")
	p.write("b.txt", "edited")
	p.hookIn("short", "Stop", "2")
	p.hookIn("long", "Stop", "1")

	p.expectShown([]string{"last", p.root, "1"}, "M a.txt", "M b.txt")
	p.expectShown([]string{"last", p.root, "2"}, "M a.txt", "M b.txt")
}

// Covers undoing a prompt by hand, then asking for the same change again.
func TestRepeatedChangeIsShown(t *testing.T) {
	p := newTestProject(t)
	p.write("a.txt", "edited")
	p.hook("PreToolUse", "1")
	p.write("b.txt", "edited")
	p.hook("Stop", "1")
	p.git("checkout", "-q", ".")

	p.hook("PreToolUse", "2")
	p.write("a.txt", "edited")
	p.hook("Stop", "2")
	p.expectShown([]string{"changes", p.root}, "M a.txt")

	p.hook("PreToolUse", "3")
	p.write("b.txt", "edited")
	p.hook("Stop", "3")
	p.expectShown([]string{"changes", p.root}, "M a.txt", "M b.txt")
}

// Makes sure the viewer opens when two prompts end with the same files.
func TestRepeatedPromptCountsAsNew(t *testing.T) {
	p := newTestProject(t)
	var seen []string
	for _, prompt := range []string{"1", "2"} {
		p.hook("PreToolUse", prompt)
		p.write("a.txt", "edited")
		p.hook("Stop", prompt)
		p.git("checkout", "-q", ".")

		var changes Changes
		if err := json.Unmarshal(p.command("changes", p.root), &changes); err != nil {
			t.Fatal(err)
		}
		seen = append(seen, changes.LastPrompt)
	}
	if seen[0] == seen[1] {
		t.Error("the second prompt looks the same as the first")
	}
}

// Keeps changes cleared if the prompt makes no more of them.
func TestClearDuringPrompt(t *testing.T) {
	p := newTestProject(t)
	p.hook("PreToolUse", "1")
	p.write("a.txt", "edited")
	p.command("clear", p.root)
	p.hook("Stop", "1")
	p.expectShown([]string{"changes", p.root})
}

// Covers prompts that only run commands or read files.
func TestPromptWithoutChangesLeavesNoDiff(t *testing.T) {
	p := newTestProject(t)
	p.hook("PreToolUse", "1")
	p.hook("Stop", "1")

	state, _ := p.load()
	if state.Baseline != "" || len(state.Finished) > 0 {
		t.Errorf("got %+v, want an empty state", state)
	}
}

// Catches a late snapshot that already includes another edit.
func TestParallelEditsShareASnapshot(t *testing.T) {
	p := newTestProject(t)
	names := []string{"1", "2", "3", "4", "5", "6", "7", "8"}

	var group sync.WaitGroup
	for _, name := range names {
		group.Add(1)
		go func() {
			defer group.Done()
			p.hook("PreToolUse", "1")
			p.write(name, "new")
		}()
	}
	group.Wait()
	p.hook("Stop", "1")

	p.expectLastChanges(names...)
}

// Covers a stopped prompt and one that never reported its end.
func TestInterruptedPromptStaysSeparate(t *testing.T) {
	p := newTestProject(t)

	p.hook("PreToolUse", "1")
	p.write("a.txt", "edited")
	p.hook("Interrupt", "1")
	p.expectLastChanges("a.txt")

	// Skips the end event, like a crash would
	p.hook("PreToolUse", "2")
	p.write("a.txt", "edited again")
	p.hook("PreToolUse", "3")
	p.write("b.txt", "edited")
	p.hook("Stop", "3")
	p.expectLastChanges("b.txt")
}

// Keeps the prompt open for agents, but not for background shells.
func TestWaitsForBackgroundAgents(t *testing.T) {
	p := newTestProject(t)

	p.hook("PreToolUse", "1")
	p.write("a.txt", "edited")
	p.hook("Stop", "1", BackgroundTask{"subagent"})
	if state, _ := p.load(); len(state.Finished) > 0 {
		t.Error("finished before the background agent")
	}

	p.hook("PreToolUse", "2")
	p.write("b.txt", "edited")
	p.hook("Stop", "2", BackgroundTask{"shell"})
	p.expectLastChanges("a.txt", "b.txt")
}

// Clears between prompts and in the middle of one, then undoes it.
func TestClear(t *testing.T) {
	p := newTestProject(t)
	changes := []string{"changes", p.root}

	p.hook("PreToolUse", "1")
	p.write("a.txt", "edited")
	p.hook("Stop", "1")
	p.expectShown(changes, "M a.txt")

	p.command("clear", p.root)
	p.expectShown(changes)
	p.expectShown([]string{"last", p.root, "1"}, "M a.txt")
	p.command("undo", p.root)
	p.expectShown(changes, "M a.txt")

	p.hook("PreToolUse", "2")
	p.write("b.txt", "edited")
	p.command("clear", p.root)
	p.write("c.txt", "new")
	p.expectShown(changes, "A c.txt")
	p.hook("Stop", "2")
	p.expectShown(changes, "A c.txt")
	p.command("undo", p.root)
	p.expectShown(changes, "M a.txt", "M b.txt", "A c.txt")
}

// Records only the projects the user chose, and forgets one that's turned off.
func TestSetup(t *testing.T) {
	p := newTestProject(t)
	expectRecording := func(prompt string, want bool) {
		t.Helper()
		p.hook("PreToolUse", prompt)
		p.write("a.txt", prompt)
		p.hook("Stop", prompt)
		state, _ := p.load()
		last, _ := state.lastFinished()
		if got := last.ID == prompt; got != want {
			t.Errorf("prompt %s: got recorded %v, want %v", prompt, got, want)
		}
	}
	expectRecording("all projects", true)

	p.command("setup", "off", p.root)
	expectRecording("turned off", false)
	if state, snapshots := p.load(); state.Baseline != "" || len(state.Finished) > 0 || len(p.stored(snapshots)) > 0 {
		t.Error("old changes are still there")
	}

	p.command("setup", "on", p.root)
	expectRecording("turned on", true)

	p.command("setup", "reset")
	expectRecording("removed", false)

	other := newTestProject(t)
	p.command("setup", "only", other.root)
	expectRecording("another project", false)
	p.command("setup", "only", p.root)
	expectRecording("this project", true)
}

// Deletes only old snapshots that can't be shown anymore.
func TestClean(t *testing.T) {
	p := newTestProject(t)
	var started []TreeID
	for i := range maxFinished + 2 {
		prompt := strconv.Itoa(i)
		p.hook("PreToolUse", prompt)
		p.write("a.txt", "edit "+prompt)
		p.hook("Stop", prompt)
		state, _ := p.load()
		last, _ := state.lastFinished()
		started = append(started, last.Before)
		p.command("clear", p.root)
	}
	p.hook("PreToolUse", "running")
	state, snapshots := p.load()
	before := p.stored(snapshots)

	if err := snapshots.Clean(state.snapshots(), cleanMinAge); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(p.stored(snapshots), before) {
		t.Error("deleted a recent snapshot")
	}

	// Makes everything old and due for cleaning
	old := time.Now().Add(-2 * cleanMinAge)
	for _, path := range before {
		if err := os.Chtimes(path, old, old); err != nil {
			t.Fatal(err)
		}
	}
	store := Store{filepath.Dir(snapshots.objects)}
	if err := store.Update(func(state *State) error { state.Cleaned = time.Time{}; return nil }); err != nil {
		t.Fatal(err)
	}
	p.write("a.txt", "last edit")
	p.hook("Stop", "running")

	// Skips the first snapshot, since the project's own commit has the same files
	if _, err := snapshots.ReadFile(started[1], "a.txt"); err == nil {
		t.Error("kept an old snapshot")
	}
	p.expectLastChanges("a.txt")
	state, _ = p.load()
	for _, tree := range state.snapshots() {
		if _, err := snapshots.git("archive", string(tree)); err != nil {
			t.Error(err)
		}
	}
}

func TestForgetsUnfinishedPrompts(t *testing.T) {
	p := newTestProject(t)
	p.hookIn("closed", "PreToolUse", "1")
	p.hookIn("open", "PreToolUse", "2")
	_, snapshots := p.load()
	store := Store{filepath.Dir(snapshots.objects)}
	err := store.Update(func(state *State) error {
		prompt := state.Running["closed"]
		prompt.Started = time.Now().Add(-2 * maxRunning)
		state.Running["closed"] = prompt
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}

	p.write("a.txt", "edited")
	p.hookIn("other", "PreToolUse", "3")
	p.write("b.txt", "edited")
	p.hookIn("other", "Stop", "3")

	state, _ := p.load()
	if _, running := state.Running["closed"]; running {
		t.Error("kept a prompt that never finished")
	}
	if _, running := state.Running["open"]; !running {
		t.Error("forgot a recent prompt")
	}
	p.expectShown([]string{"changes", p.root}, "M a.txt", "M b.txt")
}

// Deletes only old data, and records the project again if it's used later.
func TestDeletesUnusedProjects(t *testing.T) {
	p := newTestProject(t)
	unused, recent := newTestProject(t), newTestProject(t)
	unused.home, recent.home = p.home, p.home
	for _, project := range []testProject{unused, recent} {
		project.hook("PreToolUse", "1")
		project.write("a.txt", "edited")
		project.hook("Stop", "1")
	}
	_, snapshots := unused.load()
	old := time.Now().Add(-2 * maxUnused)
	if err := os.Chtimes(filepath.Join(filepath.Dir(snapshots.objects), "state.json"), old, old); err != nil {
		t.Fatal(err)
	}

	// Cleans every project, since this one never did
	p.hook("PreToolUse", "1")
	p.hook("Stop", "1")

	if files := unused.stored(snapshots); len(files) > 0 {
		t.Errorf("kept %d old files", len(files))
	}
	unused.expectShown([]string{"changes", unused.root})
	recent.expectShown([]string{"changes", recent.root}, "M a.txt")

	unused.hook("PreToolUse", "2")
	unused.write("b.txt", "edited")
	unused.hook("Stop", "2")
	unused.expectShown([]string{"changes", unused.root}, "M b.txt")
}

func (p testProject) stored(snapshots Snapshots) []string {
	p.Helper()
	files, err := filepath.Glob(filepath.Join(snapshots.objects, "??", "*"))
	if err != nil {
		p.Fatal(err)
	}
	return files
}

// Records a session that started in another project, or in a deleted folder.
func TestMovedSession(t *testing.T) {
	p := newTestProject(t)
	other := newTestProject(t)
	p.command("setup", "reset")
	p.command("setup", "only", p.root)

	for _, start := range []string{other.root, filepath.Join(other.root, "deleted")} {
		p.hookFrom(start, "PreToolUse", start)
		p.write("a.txt", start)
		p.hookFrom(start, "Stop", start)
		state, _ := p.load()
		if last, _ := state.lastFinished(); last.ID != start {
			t.Errorf("didn't record a session started in %s", start)
		}
	}
	p.expectLastChanges("a.txt")
}
