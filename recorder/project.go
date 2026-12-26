package main

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

var ErrNoProject = errors.New("not in a git project")

type Project struct {
	Root string
}

// Looks for a git project in a folder and its parents.
func FindProject(folder string) (Project, error) {
	folder, err := filepath.Abs(folder)
	if err != nil {
		return Project{}, err
	}
	folder, err = filepath.EvalSymlinks(folder)
	if err != nil {
		return Project{}, err
	}

	for {
		if _, err := os.Stat(filepath.Join(folder, ".git")); err == nil {
			return Project{Root: folder}, nil
		}
		parent := filepath.Dir(folder)
		if parent == folder {
			return Project{}, ErrNoProject
		}
		folder = parent
	}
}

// Readable folder name unique to the project's path.
func (p Project) StorageName() string {
	hash := sha256.Sum256([]byte(p.Root))
	return fmt.Sprintf("%s-%x", filepath.Base(p.Root), hash[:4])
}
