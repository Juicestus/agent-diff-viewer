package main

import "path/filepath"

// Remembers which projects to record
type Config struct {
	All      bool            `json:"all"`
	Projects map[string]bool `json:"projects"` // by root, takes priority over all
}

func newConfig() Config {
	return Config{Projects: map[string]bool{}}
}

func (c Config) isOn(project Project) bool {
	if on, chosen := c.Projects[project.Root]; chosen {
		return on
	}
	return c.All
}

// Records nothing until the user sets it up
func readConfig(home string) (Config, error) {
	config := newConfig()
	err := readJSON(configPath(home), &config)
	return config, err
}

func updateConfig(home string, change func(*Config)) error {
	config, err := readConfig(home)
	if err != nil {
		return err
	}
	change(&config)
	return writeJSON(configPath(home), config)
}

func configPath(home string) string {
	return filepath.Join(home, "config.json")
}
