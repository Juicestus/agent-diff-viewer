package main

import (
	"slices"
	"time"
)

type TreeID string

type State struct {
	Baseline TreeID                   `json:"baseline"` // first snapshot since the last clear
	Previous TreeID                   `json:"previous"` // baseline before the last clear
	Running  map[string]RunningPrompt `json:"running"`  // by session
	Last     *FinishedPrompt          `json:"last"`     // latest prompt that changed files
	Cleaned  time.Time                `json:"cleaned"`  // when old snapshots were last deleted
}

type RunningPrompt struct {
	ID      string `json:"id"`
	Before  TreeID `json:"before"`
	Waiting bool   `json:"waiting"` // on background agents
}

type FinishedPrompt struct {
	ID      string `json:"id"`
	Session string `json:"session"`
	Before  TreeID `json:"before"`
	After   TreeID `json:"after"`
}

func newState() State {
	return State{Running: map[string]RunningPrompt{}}
}

func (s *State) isRecording(input HookInput) bool {
	prompt, running := s.Running[input.Session]
	return running && (prompt.Waiting || prompt.ID == input.Prompt)
}

func (s *State) startPrompt(input HookInput, tree TreeID) {
	prompt := RunningPrompt{ID: input.Prompt, Before: tree}

	// Continues a prompt that already ended
	if s.Last != nil && s.Last.Session == input.Session && s.Last.ID == input.Prompt && input.Prompt != "" {
		prompt.Before = s.Last.Before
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
		s.Last = &FinishedPrompt{ID: prompt.ID, Session: session, Before: prompt.Before, After: tree}
	}
	if s.Baseline == tree && len(s.Running) == 0 {
		s.Baseline = "" // nothing to review
	}
}

// Starts over from the current files if a prompt is still running.
func (s *State) clear(current TreeID) {
	if s.Baseline == "" {
		return
	}
	s.Previous = s.Baseline
	s.Baseline = ""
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

func (s State) lastPromptStart() TreeID {
	if s.Last == nil {
		return ""
	}
	return s.Last.Before
}

// Lists every snapshot that can still be shown
func (s State) snapshots() []TreeID {
	trees := []TreeID{s.Baseline, s.Previous}
	for _, prompt := range s.Running {
		trees = append(trees, prompt.Before)
	}
	if s.Last != nil {
		trees = append(trees, s.Last.Before, s.Last.After)
	}
	return slices.DeleteFunc(trees, func(tree TreeID) bool { return tree == "" })
}
