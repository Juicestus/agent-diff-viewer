package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	cleanInterval = 24 * time.Hour
	cleanMinAge   = time.Hour // leaves snapshots that are still being taken
	maxRunning    = 24 * time.Hour
	maxUnused     = 60 * 24 * time.Hour
)

// Deletes stored files that none of the given snapshots use
func (s Snapshots) Clean(keep []TreeID, minAge time.Duration) error {
	used, err := s.objectsIn(keep)
	if err != nil {
		return err
	}

	return filepath.WalkDir(s.objects, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}

		// Git splits each id into a two letter folder and a file name
		folder := filepath.Base(filepath.Dir(path))
		if len(folder) != 2 || used[folder+entry.Name()] {
			return nil
		}
		info, err := entry.Info()
		if err != nil || time.Since(info.ModTime()) < minAge {
			return err
		}
		return os.Remove(path)
	})
}

// Deletes the data of projects that haven't recorded anything for a long time
func deleteUnused(home string) error {
	paths, err := filepath.Glob(filepath.Join(home, "*", "state.json"))
	if err != nil {
		return err
	}

	var problems []error
	for _, path := range paths {
		store := Store{filepath.Dir(path)}
		if store.isUnused() {
			problems = append(problems, store.deleteData())
		}
	}
	return errors.Join(problems...)
}

// Finds the ids of every file and folder in the snapshots
func (s Snapshots) objectsIn(trees []TreeID) (map[string]bool, error) {
	ids := map[string]bool{}
	for _, tree := range trees {
		output, err := s.git("ls-tree", "-r", "-t", "-z", string(tree))
		if err != nil {
			return nil, err
		}
		ids[string(tree)] = true

		// Reads the id from lines of mode, type, id and path
		for _, line := range strings.Split(string(output), "\x00") {
			if fields := strings.Fields(line); len(fields) > 2 {
				ids[fields[2]] = true
			}
		}
	}
	return ids, nil
}
