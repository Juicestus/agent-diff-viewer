package main

import (
	"os"
	"path/filepath"
	"time"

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
	return s.withLock(func() error {
		state, err := s.Read()
		if err != nil {
			return err
		}
		if err := change(&state); err != nil {
			return err
		}
		return writeJSON(s.statePath(), state)
	})
}

// Every change to the project's data saves the state again
func (s Store) isUnused() bool {
	info, err := os.Stat(s.statePath())
	return err == nil && time.Since(info.ModTime()) > maxUnused
}

// Keeps the folder and lock, since another process could be waiting for them
func (s Store) deleteData() error {
	return s.withLock(func() error {
		if !s.isUnused() {
			return nil
		}
		if err := os.Remove(s.statePath()); err != nil {
			return err
		}
		return os.RemoveAll(filepath.Join(s.dir, "objects"))
	})
}

func (s Store) withLock(action func() error) error {
	lock := flock.New(filepath.Join(s.dir, "lock"))
	if err := lock.Lock(); err != nil {
		return err
	}
	defer lock.Unlock()
	return action()
}

func (s Store) statePath() string {
	return filepath.Join(s.dir, "state.json")
}
