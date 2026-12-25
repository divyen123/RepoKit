import { useRef, useState } from 'react';
import { apiRequest } from '../core/apiClient.js';

/**
 * Team notes on columns. With a connection, `saveNote` also sends a note to the server. `unsaved` lists the notes
 * that did not get there, and `saveAgain` sends those once more.
 */
export function useColumnNotes(projectId, connectionId, firstNotes) {
  const [notes, setNotes] = useState(firstNotes);
  const [unsaved, setUnsaved] = useState([]);
  const newest = useRef({}); // what was sent last for each note, because the answer to an older text can come later

  async function send({ project, connection, body }) {
    const key = `${body.schemaName}.${body.tableName}.${body.columnName}`, id = `${connection} ${key}`;
    newest.current[id] = body;
    if (connection === connectionId) setNotes((prev) => ({ ...prev, [key]: body.note }));
    setUnsaved((prev) => prev.map((note) => (note.id === id ? { ...note, body, isSaving: true } : note)));
    let failed = [];
    try {
      await apiRequest(`/api/projects/${project}/db/connections/${connection}/notes`, { method: 'PUT', body });
    } catch (err) {
      failed = [{ id, project, connection, body, error: err.message }];
    }
    if (newest.current[id] === body) setUnsaved((prev) => [...prev.filter((note) => note.id !== id), ...failed]);
  }

  function saveNote(body) {
    if (projectId && connectionId) void send({ project: projectId, connection: connectionId, body });
  }

  function saveAgain() {
    for (const note of unsaved) if (!note.isSaving) void send(note);
  }

  return { notes, setNotes, unsaved, saveNote, saveAgain };
}
