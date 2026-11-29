export declare type CompletionFn = (index: number, tokens: string[], ...args: any[]) => string;
export declare type CompletionHandler = {
    fn: CompletionFn;
    args: any[];
};
export declare type TerminalSize = {
    rows: number;
    cols: number;
};
export declare type ActivePrompt = {
    prompt: string;
    continuationPrompt?: string;
    resolve: (value?: (PromiseLike<any> | any)) => void;
    reject: (reason?: any) => void;
};
