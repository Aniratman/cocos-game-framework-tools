export type CommandHandler = (args: readonly string[]) => Promise<number>;

export class CommandDispatcher {
    private readonly commands = new Map<string, CommandHandler>();

    public register(name: string, handler: CommandHandler): void {
        this.commands.set(name, handler);
    }

    public async dispatch(name: string, args: readonly string[] = []): Promise<number> {
        const handler = this.commands.get(name);
        if (handler === undefined) {
            return 1;
        }

        return handler(args);
    }
}
