/** The application menu at the left of the header: open / load / create, and the analysis toggle. */
import { useState, type ReactNode } from 'react'
import Button from '@mui/material/Button'
import Divider from '@mui/material/Divider'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import AddchartIcon from '@mui/icons-material/Addchart'
import CategoryIcon from '@mui/icons-material/Category'
import ExpandLess from '@mui/icons-material/ExpandLess'
import ExpandMore from '@mui/icons-material/ExpandMore'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import KeyboardIcon from '@mui/icons-material/Keyboard'
import MenuIcon from '@mui/icons-material/Menu'
import { statsToggled } from '../features/review/reviewSlice'
import { chooseClassFile, chooseDataset } from '../features/review/thunks'
import { useAppDispatch, useAppSelector } from '../store/hooks'

export default function MainMenu({ onCreateDatabase }: { onCreateDatabase: () => void }) {
  const dispatch = useAppDispatch()
  const noDataset = useAppSelector((s) => s.dataset.root === null)
  const hasClasses = useAppSelector((s) => s.dataset.classSet !== null)
  const showStats = useAppSelector((s) => s.review.showStats)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const close = (): void => setAnchor(null)

  const item = (label: string, title: string, icon: ReactNode, run: () => void, disabled = false) => (
    <MenuItem title={title} disabled={disabled} onClick={() => { close(); run() }}>
      <ListItemIcon>{icon}</ListItemIcon>
      <ListItemText>{label}</ListItemText>
    </MenuItem>
  )
  return (
    <>
      <Button
        variant="contained"
        startIcon={<MenuIcon />}
        title="Open a dataset, load class files or create a database"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(e) => { e.currentTarget.blur(); setAnchor(e.currentTarget) }}
      >
        Menu
      </Button>
      {/* Focus must not go back to the button: it would take Space / Enter from the triage keys. */}
      <Menu anchorEl={anchor} open={anchor !== null} onClose={close} disableRestoreFocus>
        {item('Open dataset…', 'Choose the dataset folder: the one with compare_results.db, images and labels',
          <FolderOpenIcon fontSize="small" />, () => void dispatch(chooseDataset()))}
        {item('Create database…', 'Run an ONNX model over a folder of images and compare it with the labels (GT)',
          <AddchartIcon fontSize="small" />, onCreateDatabase)}
        <Divider />
        {item('Load .maloi…', 'Load the class names, groups and focus classes from a .maloi file (open a dataset first)',
          <CategoryIcon fontSize="small" />, () => void dispatch(chooseClassFile('maloi')), noDataset)}
        {item('Load config…', 'Load the keyboard shortcut of each class from a config.config file (open a dataset first)',
          <KeyboardIcon fontSize="small" />, () => void dispatch(chooseClassFile('config')), noDataset)}
        <Divider />
        {item(showStats ? 'Hide analysis and filters' : 'Show analysis and filters',
          'Show or hide the statistics and the filter bar; the filters stay active while hidden',
          showStats ? <ExpandLess fontSize="small" /> : <ExpandMore fontSize="small" />, () => dispatch(statsToggled()), !hasClasses)}
      </Menu>
    </>
  )
}
