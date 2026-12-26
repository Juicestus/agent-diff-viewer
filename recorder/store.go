package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/gofrs/flock"
)

type Store struct {
	dir string
}

func OpenStore(home string, project Project) (Store, error) {
	dir := filepath.Join(home, project.StorageName())
	return Store{dir}, os.MkdirAll(dir, 0o700)
}

// Returns an empty state for a new project.
func (s Store) Read() (State, error) {
	state := State{Running: map[string]RunningPrompt{}}

	data, err := os.ReadFile(s.statePath())
	if errors.Is(err, fs.ErrNotExist) {
		return state, nil
	}
	if err != nil {
		return state, err
	}

	if err := json.Unmarshal(data, &state); err != nil {
		return state, fmt.Errorf("invalid state in %s: %w", s.statePath(), err)
	}
	return state, nil
}

// Locked update
func (s Store) Update(change func(*State) error) error {
	lock := flock.New(filepath.Join(s.dir, "lock"))
	if err := lock.Lock(); err != nil {
		return err
	}
	defer lock.Unlock()

	state, err := s.Read()
	if err != nil {
		return err
	}
	if err := change(&state); err != nil {
		return err
	}
	return s.write(state)
}

func (s Store) write(state State) error {
	data, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}

	// Prevents readers from seeing a partially written file
	temp := s.statePath() + ".tmp"
	if err := os.WriteFile(temp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(temp, s.statePath())
}

func (s Store) statePath() string {
	return filepath.Join(s.dir, "state.json")
}
