import { normalizeRelPath } from './ignoreRules.js';

function sortNodes(nodes) {
  nodes.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'folder' ? -1 : 1;
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
  for (const node of nodes) {
    if (node.children) {
      sortNodes(node.children);
    }
  }
  return nodes;
}

export function buildFileTree(filePaths) {
  const root = [];
  const folderMap = new Map();

  for (const rawPath of filePaths) {
    const relPath = normalizeRelPath(rawPath);
    if (!relPath) continue;

    const parts = relPath.split('/');
    let currentList = root;
    let currentPath = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isFile = i === parts.length - 1;
      currentPath = currentPath ? `${currentPath}/${part}` : part;

      if (isFile) {
        currentList.push({
          name: part,
          path: currentPath,
          type: 'file',
        });
      } else {
        let folder = folderMap.get(currentPath);
        if (!folder) {
          folder = {
            name: part,
            path: currentPath,
            type: 'folder',
            children: [],
          };
          folderMap.set(currentPath, folder);
          currentList.push(folder);
        }
        currentList = folder.children;
      }
    }
  }

  return sortNodes(root);
}

export function getDescendantFilePaths(node) {
  if (!node) return [];
  if (node.type === 'file') return [node.path];
  const paths = [];
  for (const child of node.children || []) {
    paths.push(...getDescendantFilePaths(child));
  }
  return paths;
}

export function filterTree(tree, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return tree;

  const result = [];
  for (const node of tree || []) {
    if (node.type === 'file') {
      if (node.path.toLowerCase().includes(q) || node.name.toLowerCase().includes(q)) {
        result.push(node);
      }
    } else {
      const matchingChildren = filterTree(node.children, q);
      if (matchingChildren.length > 0 || node.name.toLowerCase().includes(q)) {
        result.push({
          ...node,
          children: matchingChildren.length > 0 ? matchingChildren : node.children,
        });
      }
    }
  }
  return result;
}

export function collectAllFolderPaths(tree) {
  const folders = [];
  const walk = (nodes) => {
    for (const node of nodes || []) {
      if (node.type === 'folder') {
        folders.push(node.path);
        walk(node.children);
      }
    }
  };
  walk(tree);
  return folders;
}
