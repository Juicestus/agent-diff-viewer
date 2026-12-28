package main

import (
	"errors"
	"path/filepath"
	"slices"
	"time"
)

// Holds the captured input payload from the hook call
type HookInput struct {
	Event           string           `json:"hook_event_name"`
	Session         string           `json:"session_id"`
	Prompt          string           `json:"prompt_id"`
	Folder          string           `json:"cwd"`
	BackgroundTasks []BackgroundTask `json:"background_tasks"`
}

type BackgroundTask struct {
	Type string `json:"type"`
}

type Recorder struct {
	project Project
	store   Store
}

func (r Recorder) BeforeEdit(input HookInput) error {
	// Checks without the lock first, since most edits stop here
	state, err := r.store.Read()
	if err != nil || state.isRecording(input) {
		return err
	}

	return r.store.Update(func(state *State) error {
		if state.isRecording(input) {
			return nil
		}
		tree, err := r.takeSnapshot()
		if err != nil {
			return err
		}
		state.startPrompt(input, tree)
		return nil
	})
}

func (r Recorder) EndPrompt(input HookInput) error {
	state, err := r.store.Read()
	if err != nil {
		return err
	}
	if _, running := state.Running[input.Session]; !running {
		return nil
	}

	err = r.store.Update(func(state *State) error {
		if input.hasBackgroundAgents() {
			state.waitForAgents(input.Session)
			return nil
		}
		tree, err := r.takeSnapshot()
		if err != nil {
			return err
		}
		state.finishPrompt(input.Session, tree)
		return nil
	})
	if err != nil || time.Since(state.Cleaned) < cleanInterval {
		return err
	}
	return r.clean()
}

func (r Recorder) clean() error {
	snapshots, err := OpenSnapshots(r.store, r.project)
	if err != nil {
		return err
	}
	err = r.store.Update(func(state *State) error {
		state.Cleaned = time.Now()
		state.forgetUnfinished()
		return snapshots.Clean(state.snapshots(), cleanMinAge)
	})
	return errors.Join(err, deleteUnused(filepath.Dir(r.store.dir)))
}

func (r Recorder) takeSnapshot() (TreeID, error) {
	snapshots, err := OpenSnapshots(r.store, r.project)
	if err != nil {
		return "", err
	}
	return snapshots.Take()
}

// Ignores background shells, which can run forever
func (input HookInput) hasBackgroundAgents() bool {
	return slices.ContainsFunc(input.BackgroundTasks, func(task BackgroundTask) bool {
		return task.Type == "subagent" || task.Type == "workflow" || task.Type == "teammate"
	})
}
