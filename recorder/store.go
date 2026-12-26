package main

import (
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
	state := newState()
	err := readJSON(s.statePath(), &state)
	return state, err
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
	return writeJSON(s.statePath(), state)
}

func (s Store) statePath() string {
	return filepath.Join(s.dir, "state.json")
}
