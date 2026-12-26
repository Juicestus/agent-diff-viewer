package main

import (
	"encoding/json"
	"errors"
	"os"
)

var errSetupUsage = errors.New("usage: recorder setup status|on|only|off <folder>, or recorder setup on-all|reset")

type SetupStatus struct {
	Home string `json:"home"`
	Root string `json:"root"` // empty outside a git project
	All  bool   `json:"all"`
	On   bool   `json:"on"`
}

// Runs the commands that choose which projects to record
func runSetup(home string, args []string) error {
	switch {
	case len(args) == 1 && args[0] == "on-all":
		return updateConfig(home, func(config *Config) { config.All = true })
	case len(args) == 1 && args[0] == "reset":
		return updateConfig(home, func(config *Config) { *config = newConfig() })
	case len(args) != 2:
		return errSetupUsage
	}

	project, err := FindProject(args[1])
	if args[0] == "status" && errors.Is(err, ErrNoProject) {
		return printStatus(home, Project{})
	}
	if err != nil {
		return err
	}

	switch args[0] {
	case "status":
		return printStatus(home, project)
	case "on":
		return updateConfig(home, func(config *Config) { config.Projects[project.Root] = true })
	case "only":
		return updateConfig(home, func(config *Config) {
			config.All = false
			config.Projects[project.Root] = true
		})
	case "off":
		return turnOff(home, project)
	default:
		return errSetupUsage
	}
}

func printStatus(home string, project Project) error {
	config, err := readConfig(home)
	if err != nil {
		return err
	}
	return json.NewEncoder(os.Stdout).Encode(SetupStatus{
		Home: home,
		Root: project.Root,
		All:  config.All,
		On:   project.Root != "" && config.isOn(project),
	})
}

func turnOff(home string, project Project) error {
	err := updateConfig(home, func(config *Config) { config.Projects[project.Root] = false })
	if err != nil {
		return err
	}
	store, err := OpenStore(home, project)
	if err != nil {
		return err
	}
	snapshots, err := OpenSnapshots(store, project)
	if err != nil {
		return err
	}

	// Prevents old changes from coming back if it's turned on again
	return store.Update(func(state *State) error {
		*state = newState()
		return snapshots.Clean(nil, 0)
	})
}
