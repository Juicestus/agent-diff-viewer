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
}

export class Recorder {
    constructor(
        private readonly program: string,
        private readonly folder: string,
    ) {}

    async changes(): Promise<Changes> {
        return JSON.parse(await this.run("changes"));
    }

    async lastPromptChanges(): Promise<Changes> {
        return JSON.parse(await this.run("last"));
    }

    async clear(): Promise<void> {
        await this.run("clear");
    }

    async undoClear(): Promise<void> {
        await this.run("undo");
    }

    show(snapshot: string, file: string): Promise<string> {
        return this.run("show", snapshot, file);
    }

    private async run(command: string, ...args: string[]): Promise<string> {
        const { stdout } = await run(this.program, [command, this.folder, ...args], { maxBuffer: Infinity });
        return stdout;
    }
}
