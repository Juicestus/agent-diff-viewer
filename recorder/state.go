package main

import (
	"maps"
	"slices"
	"time"
)

type TreeID string

const maxFinished = 20

type State struct {
	Baseline TreeID                   `json:"baseline"` // first snapshot since the last clear
	Previous TreeID                   `json:"previous"` // baseline before the last clear
	Cleared  time.Time                `json:"cleared"`  // when the user last cleared
	Running  map[string]RunningPrompt `json:"running"`  // by session
	Finished []FinishedPrompt         `json:"finished"` // recent prompts that changed files, newest last
	Cleaned  time.Time                `json:"cleaned"`  // when old snapshots were last deleted
}

type RunningPrompt struct {
	ID      string    `json:"id"`
	Started time.Time `json:"started"`
	Before  TreeID    `json:"before"`
	Waiting bool      `json:"waiting"` // on background agents
}

type FinishedPrompt struct {
	ID      string    `json:"id"`
	Session string    `json:"session"`
	Started time.Time `json:"started"`
	Before  TreeID    `json:"before"`
	After   TreeID    `json:"after"`
}

func newState() State {
	return State{Running: map[string]RunningPrompt{}}
}

func (s *State) isRecording(input HookInput) bool {
	prompt, running := s.Running[input.Session]
	return running && (prompt.Waiting || prompt.ID == input.Prompt)
}

func (s *State) startPrompt(input HookInput, tree TreeID) {
	prompt := RunningPrompt{ID: input.Prompt, Started: time.Now(), Before: tree}

	// Continues a prompt that already ended
	if i := s.findFinished(input.Session, input.Prompt); i >= 0 {
		prompt.Started = s.Finished[i].Started
		prompt.Before = s.Finished[i].Before
	}

	if s.Baseline == "" {
		s.Baseline = tree
	}
	s.Running[input.Session] = prompt
}

func (s *State) waitForAgents(session string) {
	if prompt, running := s.Running[session]; running {
		prompt.Waiting = true
		s.Running[session] = prompt
	}
}

func (s *State) finishPrompt(session string, tree TreeID) {
	prompt, running := s.Running[session]
	if !running {
		return
	}
	delete(s.Running, session)

	if prompt.Before != tree {
		s.addFinished(FinishedPrompt{
			ID:      prompt.ID,
			Session: session,
			Started: prompt.Started,
			Before:  prompt.Before,
			After:   tree,
		})
	}
	if s.Baseline != tree {
		return
	}

	// Still shows a prompt that put the files back to how they were at the last clear
	if prompt.Before != tree && prompt.Started.After(s.Cleared) {
		s.Baseline = prompt.Before
	} else if len(s.Running) == 0 {
		s.Baseline = "" // nothing to review
	}
}

// Drops prompts that never ended, such as when Claude Code was closed
func (s *State) forgetUnfinished() {
	maps.DeleteFunc(s.Running, func(_ string, prompt RunningPrompt) bool {
		return time.Since(prompt.Started) > maxRunning
	})
}

// Replaces the earlier entry of a continued prompt, and drops the oldest ones
func (s *State) addFinished(prompt FinishedPrompt) {
	if i := s.findFinished(prompt.Session, prompt.ID); i >= 0 {
		s.Finished = slices.Delete(s.Finished, i, i+1)
	}
	s.Finished = append(s.Finished, prompt)
	if extra := len(s.Finished) - maxFinished; extra > 0 {
		s.Finished = slices.Delete(s.Finished, 0, extra)
	}
}

// Returns -1 if there is none
func (s State) findFinished(session, id string) int {
	return slices.IndexFunc(s.Finished, func(prompt FinishedPrompt) bool {
		return id != "" && prompt.ID == id && prompt.Session == session
	})
}

// Starts over from the current files if a prompt is still running.
func (s *State) clear(current TreeID) {
	if s.Baseline == "" {
		return
	}
	s.Previous = s.Baseline
	s.Baseline = ""
	s.Cleared = time.Now()
	if len(s.Running) > 0 {
		s.Baseline = current
	}
}

func (s *State) undoClear() {
	if s.Previous != "" {
		s.Baseline = s.Previous
		s.Previous = ""
	}
}

func (s State) lastFinished() (prompt FinishedPrompt, exists bool) {
	if len(s.Finished) == 0 {
		return FinishedPrompt{}, false
	}
	return s.Finished[len(s.Finished)-1], true
}

// Finds the snapshot from before the last few prompts
func (s State) beforeLast(count int) TreeID {
	if count < 1 || len(s.Finished) == 0 {
		return ""
	}
	recent := s.Finished[max(0, len(s.Finished)-count):]

	// Compares start times, since prompts in different sessions can overlap
	first := slices.MinFunc(recent, func(a, b FinishedPrompt) int {
		return a.Started.Compare(b.Started)
	})
	return first.Before
}

// Lists every snapshot that can still be shown
func (s State) snapshots() []TreeID {
	trees := []TreeID{s.Baseline, s.Previous}
	for _, prompt := range s.Running {
		trees = append(trees, prompt.Before)
	}
	for _, prompt := range s.Finished {
		trees = append(trees, prompt.Before)
	}
	if last, exists := s.lastFinished(); exists {
		trees = append(trees, last.After)
	}
	return slices.DeleteFunc(trees, func(tree TreeID) bool { return tree == "" })
}
