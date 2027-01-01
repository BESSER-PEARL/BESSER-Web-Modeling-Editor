/** How often code was generated since the page opened, by any generator and from any button or the chat. */
let generations = 0;

export const noteGeneration = (): void => void (generations += 1);
export const generationCount = (): number => generations;
