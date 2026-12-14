// The "new TODO" prompts in the menu-bar menu, as today's actions were. The app only reads them, which
// needs no token: clicking one opens the window at `#/run/<id>`, and the page runs it there, asking
// first if it has a question. So the token stays with the window.

/** As much of a prompt as its menu item needs. */
export interface TrayPrompt {
  id: number;
  icon: string;
  title: string;
  /** Whether it asks a question before it runs. */
  asks: boolean;
}

const toTrayPrompt = (value: unknown): TrayPrompt | null => {
  const prompt = value as Partial<Record<'id' | 'icon' | 'title' | 'place' | 'question', unknown>>;
  if (typeof prompt.id !== 'number' || prompt.place !== 'new-task') return null;
  return {
    id: prompt.id,
    icon: typeof prompt.icon === 'string' ? prompt.icon : '',
    title: typeof prompt.title === 'string' ? prompt.title : '',
    asks: typeof prompt.question === 'string' && prompt.question !== '',
  };
};

/** Reads the prompts that make a new TODO from the backend at `url`. Rejects if it can't. */
export async function newTaskPrompts(url: string): Promise<TrayPrompt[]> {
  const response = await fetch(`${url}/api/prompts`, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`/api/prompts: ${String(response.status)}`);
  const list: unknown = await response.json();
  if (!Array.isArray(list)) return [];
  return list.map(toTrayPrompt).filter((prompt) => prompt !== null);
}

/** Whether a `changed` event's data is about a prompt, so the menu should read them again. */
export function isPromptChange(data: string): boolean {
  try {
    return (JSON.parse(data) as { resource?: unknown } | null)?.resource === 'prompt';
  } catch {
    return false;
  }
}

/**
 * Returns a function that reads the prompts again and hands them to `show`, only when they changed
 * in a way the menu shows. A backend that's restarting can't say: the next change asks again.
 */
export function trayPrompts(url: string, show: (prompts: TrayPrompt[]) => void) {
  let last = '';
  return () => {
    newTaskPrompts(url).then(
      (prompts) => {
        const key = JSON.stringify(prompts);
        if (key === last) return;
        last = key;
        show(prompts);
      },
      () => undefined,
    );
  };
}
