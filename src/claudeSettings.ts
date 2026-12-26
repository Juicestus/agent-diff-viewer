import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

const HOOKS = [
    { event: "PreToolUse", matcher: "Edit|Write|NotebookEdit|Bash|mcp__.*" },
    { event: "Stop" },
    { event: "StopFailure" },
    { event: "Interrupt" },
];
const TIMEOUT_SECONDS = 30;

export const HOOK_EVENTS = HOOKS.map(({ event }) => event);

interface HookGroup {
    matcher?: string;
    hooks?: { type: string; command?: string; args?: string[]; timeout?: number }[];
}

interface Settings {
    hooks?: Record<string, HookGroup[]>;
}

// Adds and removes our hooks in the user's Claude Code settings
export class ClaudeSettings {
    readonly path = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "settings.json");

    async hasHooks(program: string): Promise<boolean> {
        const { hooks = {} } = await this.read();
        return HOOK_EVENTS.every((event) => hooks[event]?.some((group) => runs(group, program)));
    }

    async addHooks(program: string): Promise<void> {
        const settings = await this.read();
        const hooks = (settings.hooks ??= {});
        for (const { event, matcher } of HOOKS) {
            if (hooks[event]?.some((group) => runs(group, program))) continue;
            // Includes empty args so it runs directly, without a shell
            const command = { type: "command", command: program, args: [], timeout: TIMEOUT_SECONDS };
            hooks[event] = [...(hooks[event] ?? []), { matcher, hooks: [command] }];
        }
        await this.write(settings);
    }

    async removeHooks(program: string): Promise<void> {
        const settings = await this.read();
        const { hooks } = settings;
        if (!hooks) return;

        for (const event of HOOK_EVENTS) {
            if (!hooks[event]?.some((group) => runs(group, program))) continue;
            hooks[event] = hooks[event].flatMap((group) => withoutProgram(group, program));
            if (hooks[event].length === 0) delete hooks[event];
        }
        if (Object.keys(hooks).length === 0) delete settings.hooks;
        await this.write(settings);
    }

    private async read(): Promise<Settings> {
        const text = await this.readText();
        try {
            return JSON.parse(text || "{}");
        } catch {
            throw new Error(`Couldn't read ${this.path}, so nothing was changed. Check that it's valid JSON.`);
        }
    }

    private async readText(): Promise<string> {
        return fs.readFile(this.path, "utf8").catch((error) => {
            if (error.code === "ENOENT") return "";
            throw error;
        });
    }

    private async write(settings: Settings): Promise<void> {
        const indent = (await this.readText()).match(/^[ \t]+/m)?.[0] ?? "  ";
        await fs.mkdir(path.dirname(this.path), { recursive: true });

        // Follows links, since some people keep their settings in another folder
        const target = await fs.realpath(this.path).catch(() => this.path);
        const mode = await fs.stat(target).then((file) => file.mode, () => 0o600);
        const temp = `${target}.agent-diff.tmp`;
        await fs.writeFile(temp, JSON.stringify(settings, null, indent) + "\n", { mode });
        await fs.rename(temp, target);
    }
}

function runs(group: HookGroup, program: string): boolean {
    return group.hooks?.some(({ command }) => command?.includes(program)) ?? false;
}

function withoutProgram(group: HookGroup, program: string): HookGroup[] {
    if (!runs(group, program)) return [group];
    const hooks = group.hooks!.filter(({ command }) => !command?.includes(program));
    return hooks.length > 0 ? [{ ...group, hooks }] : [];
}
