import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  Pin,
  ShieldAlert,
} from 'lucide-react';
import { useMemo } from 'react';
import { getDescendantFilePaths } from '../core/fileTree.js';
import { formatTokenCount } from '../core/tokenEstimator.js';
import SpringCheck from './SpringCheck.jsx';

export default function FileTreeItem({
  node,
  depth = 0,
  files,
  tokenCounts,
  checkedSet,
  expandedSet,
  onToggleExpand,
  onToggleFile,
  onSetPathsChecked,
  rowIndex,
  onRowFocus,
  followed,
  followedName,
}) {
  const descendants = useMemo(() => (node.type === 'folder' ? getDescendantFilePaths(node) : []), [node]);

  const { allChecked, someChecked } = useMemo(() => {
    if (node.type !== 'folder') return { allChecked: false, someChecked: false };
    let count = 0;
    for (const p of descendants) {
      if (checkedSet.has(p)) count++;
    }
    return {
      allChecked: descendants.length > 0 && count === descendants.length,
      someChecked: count > 0 && count < descendants.length,
    };
  }, [node.type, descendants, checkedSet]);

  const uses = followed?.size ? (node.type === 'folder' ? descendants.filter((path) => followed.has(path)).length : Number(followed.has(node.path))) : 0;
  const followText = !uses ? '' : node.type === 'folder' ? `${uses} file${uses === 1 ? ' uses' : 's use'} ${followedName}` : `Uses ${followedName}. ${followed.get(node.path).evidence}`;
  const followMark = uses > 0 && (
    <span title={followText} className="inline-flex shrink-0 text-[var(--accent-text)]">
      <Pin className="h-3 w-3" fill="currentColor" aria-hidden="true" /><span className="sr-only">{followText}</span>
    </span>
  );

  const rowProps = rowIndex == null ? {} : {
    role: 'treeitem',
    'aria-level': depth + 1,
    'data-row-index': rowIndex,
    onFocus: () => onRowFocus?.(rowIndex),
    style: { position: 'absolute', top: rowIndex * 32, left: 0, right: 0, height: 32 },
  };

  if (node.type === 'folder') {
    const isExpanded = expandedSet.has(node.path);
    return (
      <li {...rowProps} aria-expanded={rowIndex == null ? undefined : isExpanded}>
        <div
          className="rk-transition group flex min-h-[30px] items-center gap-1.5 rounded-md px-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          style={{ paddingLeft: `${rowIndex == null ? (depth === 0 ? 6 : 8) : 6 + depth * 16}px` }}
        >
          <button
            type="button"
            onClick={() => onToggleExpand(node.path)}
            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} folder ${node.name}`}
            aria-expanded={isExpanded}
            className="flex h-5 w-4 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <SpringCheck
            checked={allChecked}
            indeterminate={someChecked}
            onChange={(next) => onSetPathsChecked(descendants, next)}
            ariaLabel={`Select all files in ${node.path}`}
            boxSize={15}
            boxRadius={4}
            rowHeight={22}
            className="shrink-0"
          />

          <button
            type="button"
            onClick={() => onToggleExpand(node.path)}
            title={node.path}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
          >
            {isExpanded ? (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
            ) : (
              <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)] opacity-80" aria-hidden="true" />
            )}
            <span className="font-mono-code truncate text-[12px] font-medium">{node.name}</span>
            {followMark}
          </button>

          <span className="rk-nums shrink-0 pr-1 text-[11px] text-[var(--text-muted)]">
            {descendants.length}
          </span>
        </div>

        {rowIndex == null && isExpanded && node.children?.length > 0 && (
          <ul
            role="group"
            className="ml-[15px] space-y-0.5 border-l border-[var(--border-subtle)] pl-1"
          >
            {node.children.map((child) => (
              <FileTreeItem
                key={child.path}
                node={child}
                depth={depth + 1}
                files={files}
                tokenCounts={tokenCounts}
                checkedSet={checkedSet}
                expandedSet={expandedSet}
                onToggleExpand={onToggleExpand}
                onToggleFile={onToggleFile}
                onSetPathsChecked={onSetPathsChecked}
              />
            ))}
          </ul>
        )}
      </li>
    );
  }

  const record = files[node.path];
  const isChecked = checkedSet.has(node.path);
  const secrets = record?.secrets || [];
  const hasHighSecret = secrets.some((s) => s.severity === 'high');
  const hasAnyWarning = Boolean(record?.isSecretFile || secrets.length > 0);
  const warningTitle = secrets.length
    ? `${secrets.length} potential secret warning${secrets.length > 1 ? 's' : ''} — excluded by default`
    : 'Sensitive filename — excluded by default';

  return (
    <li {...rowProps}>
      <div
        title={node.path}
        style={rowIndex == null ? undefined : { paddingLeft: 22 + depth * 16 }}
        className={`rk-transition flex min-h-[30px] items-center rounded-md pl-[22px] pr-2 text-xs hover:bg-[var(--bg-hover)] ${
          isChecked ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
        }`}
      >
        <SpringCheck
          checked={isChecked}
          onChange={() => onToggleFile(node.path)}
          ariaLabel={`${node.name} (${node.path})`}
          boxSize={15}
          boxRadius={4}
          fontSize={12}
          rowHeight={28}
          color="currentColor"
          className="rk-sc-tree w-full"
          label={(
            <>
              <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <span className="font-mono-code min-w-0 flex-1 truncate text-[12px]">{node.name}</span>
              {followMark}
              {hasAnyWarning && (
                <span title={warningTitle} aria-label={warningTitle} className="shrink-0">
                  {hasHighSecret ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-[var(--err-text)]" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 text-[var(--warn-text)]" aria-hidden="true" />
                  )}
                </span>
              )}
              <span className="rk-nums shrink-0 text-[11px] text-[var(--text-muted)]">
                {formatTokenCount(tokenCounts?.[node.path] ?? record?.tokenCount ?? 0)}
              </span>
            </>
          )}
        />
      </div>
    </li>
  );
}
