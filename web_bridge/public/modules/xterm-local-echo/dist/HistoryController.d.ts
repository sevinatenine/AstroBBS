/**
 * The history controller provides an ring-buffer
 */
export declare class HistoryController {
    size: number;
    cursor: number;
    entries: string[];
    constructor(size: number);
    /**
     * Returns the next entry
     */
    getNext(): string;
    /**
     * Returns the previous entry
     */
    getPrevious(): string;
    /**
     * Push an entry and maintain ring buffer size
     */
    push(entry: string): void;
    /**
     * Rewind history cursor on the last entry
     */
    rewind(): void;
}
