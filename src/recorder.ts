import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export interface ChangedFile {
    path: string;
    status: "A" | "M" | "D";
}

export interface Changes {
    root: string;
    storeDir: string;
    since: string;
    files: ChangedFile[];
    lastPrompt: string; // differs each time a prompt finishes with changes
    prompts: number; // how many finished prompts can be shown
}

export interface SetupStatus {
    home: string;
    root: string; // empty outside a git project
    all: boolean;
    on: boolean;
}

export class Recorder {
    constructor(
        readonly program: string,
        private readonly folder: string,
    ) {}

    async changes(): Promise<Changes> {
        return JSON.parse(await this.run("changes", this.folder));
    }

    async lastPromptChanges(count: number): Promise<Changes> {
        return JSON.parse(await this.run("last", this.folder, String(count)));
    }

    async clear(): Promise<void> {
        await this.run("clear", this.folder);
    }

    async undoClear(): Promise<void> {
        await this.run("undo", this.folder);
    }

    show(snapshot: string, file: string): Promise<string> {
        return this.run("show", this.folder, snapshot, file);
    }

    async setupStatus(): Promise<SetupStatus> {
        return JSON.parse(await this.run("setup", "status", this.folder));
    }

    async setupProject(choice: "on" | "only" | "off"): Promise<void> {
        await this.run("setup", choice, this.folder);
    }

    async setup(choice: "on-all" | "reset"): Promise<void> {
        await this.run("setup", choice);
    }

    private async run(...args: string[]): Promise<string> {
        const { stdout } = await run(this.program, args, { maxBuffer: Infinity });
        return stdout;
    }
}
