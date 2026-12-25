/** A sentence from words.js, with the names of tables and columns in code type. */
export default function Words({ parts }) {
  return parts.map((part, i) => (part.name === undefined ? part : <code key={i}>{part.name}</code>));
}
