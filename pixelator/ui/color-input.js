import { parseColor } from '../modules/color.js';
export function preciseColor(input, onChange) {
  const field = document.createElement('input');
  field.type = 'text';
  field.className = 'color-value';
  field.value = input.value;
  field.placeholder = '#RRGGBB or R,G,B';
  field.setAttribute('aria-label', (input.getAttribute('aria-label') || 'Base color') + ' HEX or RGB');
  field.autocomplete = 'off';
  field.autocapitalize = 'off';
  field.spellcheck = false;
  input.after(field);
  const sync = () => { field.value = input.value; field.removeAttribute('aria-invalid'); };
  input.addEventListener('input', () => { sync(); onChange(); });
  field.addEventListener('input', () => {
    const value = parseColor(field.value);
    field.setAttribute('aria-invalid', String(!value));
    if (value) { input.value = value; onChange(); }
  });
  field.addEventListener('blur', () => { if (parseColor(field.value)) sync(); });
  field.addEventListener('keydown', e => { if (e.key === 'Enter') field.blur(); });
  return sync;
}
