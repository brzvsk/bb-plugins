/** A sample row action: put a prompt with the row's source into the composer and focus it. */
export function compose(prompt: string) {
  return { steps: [{ call: "composer.insert", args: [`${prompt}\n\n{{source}}`, { at: "end", block: true }] }, { call: "composer.focus" }] };
}
