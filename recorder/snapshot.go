package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// Turns off git settings that could write inside the project
var safeConfig = []string{
	"-c", "core.splitIndex=false",
	"-c", "core.fsmonitor=false",
	"-c", "core.untrackedCache=false",
	"-c", "filter.lfs.clean=",
	"-c", "filter.lfs.process=",
	"-c", "filter.lfs.required=false",
}

type Snapshots struct {
	root           string
	index          string
	objects        string
	projectIndex   string
	projectObjects string
}

func OpenSnapshots(store Store, project Project) (Snapshots, error) {
	snapshots := Snapshots{
		root:    project.Root,
		index:   filepath.Join(store.dir, fmt.Sprintf("index-%d", os.Getpid())),
		objects: filepath.Join(store.dir, "objects"),
	}
	if err := os.MkdirAll(snapshots.objects, 0o700); err != nil {
		return snapshots, err
	}

	// Differs from the usual location in a git worktree
	output, err := runGit(project.Root, nil, "rev-parse", "--git-path", "index", "--git-path", "objects")
	if err != nil {
		return snapshots, err
	}
	paths := strings.Split(strings.TrimSpace(string(output)), "\n")
	snapshots.projectIndex = absolute(project.Root, paths[0])
	snapshots.projectObjects = absolute(project.Root, paths[1])
	return snapshots, nil
}

type ChangedFile struct {
	Path   string `json:"path"`
	Status string `json:"status"` // A for added, M for modified, D for deleted
}

func (s Snapshots) Take() (TreeID, error) {
	defer os.Remove(s.index)
	if err := s.copyProjectIndex(); err != nil {
		return "", err
	}

	// Skips files git can't read, so the error is expected
	_, _ = s.git("add", "--all", "--ignore-errors", ".")

	output, err := s.git("write-tree")
	return TreeID(strings.TrimSpace(string(output))), err
}

func (s Snapshots) ChangedFiles(before, after TreeID) ([]ChangedFile, error) {
	output, err := s.git("diff-tree", "-r", "-z", "--name-status", string(before), string(after))
	if err != nil {
		return nil, err
	}

	// Alternates between a status and a path
	fields := strings.Split(string(output), "\x00")
	files := []ChangedFile{}
	for i := 0; i+1 < len(fields); i += 2 {
		files = append(files, ChangedFile{Status: fields[i], Path: fields[i+1]})
	}
	return files, nil
}

func (s Snapshots) ReadFile(tree TreeID, path string) ([]byte, error) {
	return s.git("cat-file", "blob", string(tree)+":"+path)
}

// Saves git from reading every file again
func (s Snapshots) copyProjectIndex() error {
	info, err := os.Stat(s.projectIndex)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}

	data, err := os.ReadFile(s.projectIndex)
	if err != nil {
		return err
	}
	if err := os.WriteFile(s.index, data, 0o600); err != nil {
		return err
	}

	// Keeps the original time, which git uses to spot recent edits
	return os.Chtimes(s.index, info.ModTime(), info.ModTime())
}

func (s Snapshots) git(args ...string) ([]byte, error) {
	env := []string{
		"GIT_INDEX_FILE=" + s.index,
		"GIT_OBJECT_DIRECTORY=" + s.objects,
		"GIT_ALTERNATE_OBJECT_DIRECTORIES=" + s.projectObjects,
	}
	return runGit(s.root, env, append(safeConfig, args...)...)
}

func runGit(folder string, env []string, args ...string) ([]byte, error) {
	var stderr strings.Builder
	command := exec.Command("git", args...)
	command.Dir = folder
	command.Env = append(withoutGitSettings(os.Environ()), env...)
	command.Stderr = &stderr

	output, err := command.Output()
	if err != nil {
		return nil, fmt.Errorf("git %s: %w: %s", strings.Join(args, " "), err, stderr.String())
	}
	return output, nil
}

// Prevents the agent's own git settings from changing the snapshot
func withoutGitSettings(env []string) []string {
	var kept []string
	for _, setting := range env {
		if !strings.HasPrefix(setting, "GIT_") {
			kept = append(kept, setting)
		}
	}
	return kept
}

func absolute(root, path string) string {
	if filepath.IsAbs(path) {
		return path
	}
	return filepath.Join(root, path)
}
