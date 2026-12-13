import { mixins } from '../../../styles/js';

export const styles = (theme) => ({
  root: {
    width: '100%',
    ...mixins({ theme }).noselect,
  },
  searchBar: {
    padding: '6px 8px',
    height: 52,
    boxSizing: 'border-box',
  },
  tableWrapper: {
    ...mixins({ theme }).noOutline,
    height: `calc(100vh - 172px)`,
    overflowY: 'auto',
    overflowX: 'auto',
    borderBottom: `solid 1px ${theme.palette.fileExplorerThinLineDividerColor}`,
    borderLeft: `solid 1px ${theme.palette.fileExplorerThinLineDividerColor}`,
    [`&.onHoverDropZone`]: {
      backgroundColor: theme.palette.fileDrop,
    },
    [`&.statusBarActive`]: {
      height: `calc(100vh - 202px) !important`,
    },
  },
  selectionBox: {
    position: 'fixed',
    pointerEvents: 'none',
    zIndex: 10,
    border: '1px solid #2684ff',
    backgroundColor: 'rgba(38, 132, 255, 0.18)',
  },
});
