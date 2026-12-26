package main

import (
	"encoding/json"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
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
	p.hookFrom("", event, prompt, tasks...)
}

// Sets the folder the session started in
func (p testProject) hookFrom(start, event, prompt string, tasks ...BackgroundTask) {
	p.Helper()
	input, _ := json.Marshal(HookInput{event, "session", prompt, p.root, tasks})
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
	if state.Last == nil {
		p.Fatal("no finished prompt")
	}
	p.expectChanges(snapshots, state.Last.Before, state.Last.After, want...)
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
	for tree, want := range map[TreeID]string{state.Last.Before: "original", state.Last.After: "second edit"} {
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

// Checks the last prompt on its own and everything since the last clear.
func TestChangesAddUpAcrossPrompts(t *testing.T) {
	p := newTestProject(t)

	p.hook("PreToolUse", "1")
	p.write("a.txt", "edited")
	p.hook("Stop", "1")
	p.hook("PreToolUse", "2")
	p.write("b.txt", "edited")
	p.hook("Stop", "2")

	p.expectLastChanges("b.txt")
	state, snapshots := p.load()
	p.expectChanges(snapshots, state.Baseline, state.Last.After, "a.txt", "b.txt")
}

// Covers prompts that only run commands or read files.
func TestPromptWithoutChangesLeavesNoDiff(t *testing.T) {
	p := newTestProject(t)
	p.hook("PreToolUse", "1")
	p.hook("Stop", "1")

	state, _ := p.load()
	if state.Baseline != "" || state.Last != nil {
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
	if state, _ := p.load(); state.Last != nil {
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
	run := func(command string) Changes {
		t.Helper()
		var changes Changes
		json.Unmarshal(p.command(command, p.root), &changes)
		return changes
	}
	expect := func(changes Changes, want ...string) {
		t.Helper()
		var got []string
		for _, file := range changes.Files {
			got = append(got, file.Status+" "+file.Path)
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("got %q, want %q", got, want)
		}
	}

	p.hook("PreToolUse", "1")
	p.write("a.txt", "edited")
	p.hook("Stop", "1")
	expect(run("changes"), "M a.txt")

	run("clear")
	expect(run("changes"))
	expect(run("last"), "M a.txt")
	run("undo")
	expect(run("changes"), "M a.txt")

	p.hook("PreToolUse", "2")
	p.write("b.txt", "edited")
	run("clear")
	p.write("c.txt", "new")
	expect(run("changes"), "A c.txt")
	p.hook("Stop", "2")
	expect(run("changes"), "A c.txt")
	run("undo")
	expect(run("changes"), "M a.txt", "M b.txt", "A c.txt")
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
		if got := state.Last != nil && state.Last.ID == prompt; got != want {
			t.Errorf("prompt %s: got recorded %v, want %v", prompt, got, want)
		}
	}
	expectRecording("all projects", true)

	p.command("setup", "off", p.root)
	expectRecording("turned off", false)
	if state, snapshots := p.load(); state.Baseline != "" || state.Last != nil || len(p.stored(snapshots)) > 0 {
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
	var ended []TreeID
	for _, prompt := range []string{"1", "2", "3"} {
		p.hook("PreToolUse", prompt)
		p.write("a.txt", "edit "+prompt)
		p.hook("Stop", prompt)
		state, _ := p.load()
		ended = append(ended, state.Last.After)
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
	p.write("a.txt", "edit 4")
	p.hook("Stop", "running")

	if _, err := snapshots.ReadFile(ended[0], "a.txt"); err == nil {
		t.Error("kept the first snapshot")
	}
	p.expectLastChanges("a.txt")
	state, _ = p.load()
	for _, tree := range state.snapshots() {
		if _, err := snapshots.git("archive", string(tree)); err != nil {
			t.Error(err)
		}
	}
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
		if state, _ := p.load(); state.Last == nil || state.Last.ID != start {
			t.Errorf("didn't record a session started in %s", start)
		}
	}
	p.expectLastChanges("a.txt")
}
