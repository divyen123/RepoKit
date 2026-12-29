// Whether words can be read on what is behind them. All colours are [red, green, blue], from 0 to 255.

const light = (value) => { const part = value / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; };
const brightness = ([red, green, blue]) => 0.2126 * light(red) + 0.7152 * light(green) + 0.0722 * light(blue);
/** From 1, the same, to 21, black on white. */
export const contrast = (one, other) => { const [low, high] = [brightness(one), brightness(other)].sort((a, b) => a - b); return (high + 0.05) / (low + 0.05); };
export const colorText = (rgb) => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;

const WHITE = [255, 255, 255], DARK = [17, 24, 39];
/** The first of some colours that can be read well on `paper`, or else white or a dark one. */
export const inkFor = (paper, inks = []) => inks.find((ink) => ink && contrast(ink, paper) >= 5.5) || (contrast(WHITE, paper) > contrast(DARK, paper) ? WHITE : DARK);
