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
  const lucky = document.createElement('button');
  lucky.type = 'button';
  lucky.className = 'lucky';
  lucky.textContent = 'Lucky';
  lucky.title = "I'm feeling lucky";
  lucky.setAttribute('aria-label', lucky.title);
  lucky.onclick = () => {
    input.value = '#' + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0');
    input.dispatchEvent(new Event('input', {bubbles: true}));
  };
  input.after(field);
  field.after(lucky);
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
