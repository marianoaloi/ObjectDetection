/** Brightness / contrast / rotation sliders of the CropDialog. Double-click resets one slider. */
import Box from '@mui/material/Box'
import Slider from '@mui/material/Slider'
import Typography from '@mui/material/Typography'
import {
  BRIGHTNESS_MAX,
  BRIGHTNESS_MIN,
  CONTRAST_MAX,
  CONTRAST_MIN,
  NEUTRAL_BRIGHTNESS,
  NEUTRAL_CONTRAST,
  NEUTRAL_ROTATION,
  ROTATION_MAX,
  ROTATION_MIN,
  contrastLabel,
  type SliderValues
} from './adjustments'

interface Props {
  values: SliderValues
  onChange: (next: SliderValues) => void
  /** While a crop rectangle is drawn the sliders are off: with a crop only the crop is applied. */
  disabled?: boolean
}

interface RowProps {
  label: string
  /** Tooltip of the whole row. */
  hint: string
  value: number
  display: string
  min: number
  max: number
  step: number
  neutral: number
  marks?: boolean
  disabled?: boolean
  onValue: (value: number) => void
}

function SliderRow(props: RowProps) {
  const { label, hint, value, display, min, max, step, neutral, marks, disabled, onValue } = props
  return (
    <Box title={hint} sx={{ flex: 1, minWidth: 180, px: 1 }}>
      <Typography variant="caption" id={`crop-${label}`}>
        {label}: {display}
      </Typography>
      <Slider
        size="small"
        aria-labelledby={`crop-${label}`}
        value={value}
        min={min}
        max={max}
        step={step}
        marks={marks}
        disabled={disabled}
        onChange={(_, v) => onValue(Array.isArray(v) ? (v[0] ?? neutral) : v)}
        onDoubleClick={() => onValue(neutral)}
      />
    </Box>
  )
}

export default function CropSliders({ values, onChange, disabled = false }: Props) {
  const set = (patch: Partial<SliderValues>): void => onChange({ ...values, ...patch })
  return (
    <Box sx={{ display: 'flex', gap: 2, px: 2, flexWrap: 'wrap' }}>
      <SliderRow
        label="Brightness"
        hint="Make the whole image lighter or darker. Double-click resets it"
        value={values.brightness}
        display={String(values.brightness)}
        min={BRIGHTNESS_MIN}
        max={BRIGHTNESS_MAX}
        step={5}
        neutral={NEUTRAL_BRIGHTNESS}
        disabled={disabled}
        onValue={(brightness) => set({ brightness })}
      />
      <SliderRow
        label="Contrast"
        hint="Make the difference between light and dark stronger or weaker. Double-click resets it"
        value={values.contrast}
        display={contrastLabel(values.contrast)}
        min={CONTRAST_MIN}
        max={CONTRAST_MAX}
        step={5}
        neutral={NEUTRAL_CONTRAST}
        disabled={disabled}
        onValue={(contrast) => set({ contrast })}
      />
      <SliderRow
        label="Rotation"
        hint="Rotate the image in steps of 45°, keeping its size. Double-click resets it"
        value={values.rotation}
        display={`${String(values.rotation)}°`}
        min={ROTATION_MIN}
        max={ROTATION_MAX}
        step={45}
        marks
        neutral={NEUTRAL_ROTATION}
        disabled={disabled}
        onValue={(rotation) => set({ rotation })}
      />
    </Box>
  )
}
