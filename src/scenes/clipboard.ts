/** Chromium's list of what the page may use. Asking for the clipboard where a frame forbids it logs an error. */
interface PolicyDocument extends Document {
  readonly featurePolicy?: { allowsFeature(name: string): boolean };
}

/** Copies text, also where the clipboard API is refused or missing. False when nothing worked. */
export async function copyText(text: string): Promise<boolean> {
  const allowed = (document as PolicyDocument).featurePolicy?.allowsFeature('clipboard-write') ?? true;
  if (allowed && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Refused. The old way may still be open.
    }
  }
  return copyBySelection(text);
}

function copyBySelection(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  // Read-only keeps the keyboard of a phone shut.
  area.readOnly = true;
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.append(area);
  area.select();
  area.setSelectionRange(0, text.length);
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
