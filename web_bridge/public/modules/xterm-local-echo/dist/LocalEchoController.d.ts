import { Terminal } from 'xterm';
import { HistoryController } from "./HistoryController";
import { LocalEchoControllerOptions } from "./LocalEchoControllerOptions";
import { ActivePrompt, CompletionFn, CompletionHandler, TerminalSize } from "./types";
/**
 * A local terminal controller is responsible for displaying messages
 * and handling local echo for the terminal.
 *
 * Local echo supports most of bash-like input primitives. Namely:
 * - Arrow navigation on the input
 * - Alt-arrow for word-boundary navigation
 * - Alt-backspace for word-boundary deletion
 * - Multi-line input for incomplete commands
 * - Auto-complete hooks
 */
export default class LocalEchoController {
    term: Terminal;
    _active: boolean;
    _activeCharPrompt: ActivePrompt | null;
    _activePrompt: ActivePrompt | null;
    _autocompleteHandlers: CompletionHandler[];
    _cursor: number;
    _input: string;
    _termSize: TerminalSize;
    history: HistoryController;
    maxAutocompleteEntries: number;
    constructor(term: Terminal, options?: LocalEchoControllerOptions);
    private readonly activePrompt;
    private readonly continuationPrompt;
    /**
     * Abort a pending read operation
     */
    abortRead(reason?: string): void;
    /**
     * Register a handler that will be called to satisfy auto-completion
     */
    addAutocompleteHandler(fn: CompletionFn, ...args: any[]): void;
    /**
     * Prints a message and properly handles new-lines
     */
    print(message: string): void;
    /**
     * Prints a list of items using a wide-format
     */
    printWide(items: string[], padding?: number): void;
    /**
     * Prints a message and changes line
     */
    println(message: string): void;
    /**
     * Return a promise that will resolve when the user has completed
     * typing a single line
     */
    read(prompt: string, continuationPrompt?: string): Promise<string>;
    /**
     * Return a promise that will be resolved when the user types a single
     * character.
     *
     * This can be active in addition to `.read()` and will be resolved in
     * priority before it.
     */
    readChar(prompt: string): Promise<any>;
    /**
     * Remove a previously registered auto-complete handler
     */
    removeAutocompleteHandler(fn: CompletionFn): void;
    /**
     * Advances the `offset` as required in order to accompany the prompt
     * additions to the input.
     */
    private applyPromptOffset;
    /**
     * Apply prompts to the given input
     */
    private applyPrompts;
    /**
     * Clears the current prompt
     *
     * This function will erase all the lines that display the current prompt
     * and move the cursor in the beginning of the first line of the prompt.
     */
    private clearInput;
    /**
     * Erase a character at cursor location
     */
    private handleCursorErase;
    /**
     * Insert character at cursor location
     */
    private handleCursorInsert;
    /**
     * Move cursor at given direction
     */
    private handleCursorMove;
    /**
     * Handle a single piece of information from the terminal.
     */
    private handleData;
    /**
     * Handle input completion
     */
    private handleReadComplete;
    /**
     * Handle terminal input
     */
    private handleTermData;
    /**
     * Handle terminal resize
     *
     * This function clears the prompt using the previous configuration,
     * updates the cached terminal size information and then re-renders the
     * input. This leads (most of the times) into a better formatted input.
     */
    private handleTermResize;
    /**
     * This function completes the current input, calls the given callback
     * and then re-displays the prompt.
     */
    private printAndRestartPrompt;
    /**
     * Set the new cursor position, as an offset on the input string
     *
     * This function:
     * - Calculates the previous and current
     */
    private setCursor;
    /**
     * Replace input with the new input given
     *
     * This function clears all the lines that the current input occupies and
     * then replaces them with the new input.
     */
    private setInput;
}
