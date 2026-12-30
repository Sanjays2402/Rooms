import { Dialog } from '@base-ui/react/dialog'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Select } from '@base-ui/react/select'
import { Slider } from '@base-ui/react/slider'
import { Switch } from '@base-ui/react/switch'
import { Tooltip } from '@base-ui/react/tooltip'
import { AppWindow, Check, ChevronDown, X } from 'lucide-react'
import { useId, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

const BUTTON = {
  solid: 'bg-solid text-on-solid hover:opacity-90 h-11 px-6 text-body font-semibold',
  soft: 'bg-field hover:bg-field-hover h-9 px-3.5 text-small font-medium',
  bare: 'text-quiet hover:text-ink h-11 px-3 text-body font-medium',
}
export const Button = ({
  look = 'soft',
  className,
  ...p
}: { look?: keyof typeof BUTTON } & ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button
    type="button"
    className={cx(
      'inline-flex shrink-0 items-center justify-center gap-2 rounded-control whitespace-nowrap',
      'transition-[background-color,color,opacity,scale] duration-150 ease-out active:scale-[0.98]',
      'disabled:pointer-events-none disabled:opacity-45',
      BUTTON[look],
      className,
    )}
    {...p}
  />
)
export const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="min-w-5 rounded-[0.3125rem] border border-current/25 px-1.5 text-center font-sans text-[0.75rem] leading-5 font-medium opacity-70">
    {children}
  </kbd>
)
export const AppIcon = ({ icon, size = 20 }: { icon: string | null; size?: number }) =>
  icon ? (
    <img src={icon} alt="" width={size} height={size} draggable={false} />
  ) : (
    <AppWindow size={size} strokeWidth={1.5} aria-hidden="true" />
  )

/** A few words about a small button, while you point at it or reach it with the keyboard. */
export const Tip = ({
  title,
  lines,
  children,
}: {
  title: string
  lines?: string[]
  children: ReactElement
}) => (
  <Tooltip.Root>
    <Tooltip.Trigger delay={250} render={children} />
    <Tooltip.Portal>
      <Tooltip.Positioner sideOffset={8} side="bottom" className="z-10">
        <Tooltip.Popup className="max-w-72 rounded-control bg-panel px-3 py-2 text-small text-ink shadow-[0_0_0_1px_var(--panel-edge),0_12px_28px_-12px_rgb(0_0_0/0.55)] transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0">
          <p className="font-medium">{title}</p>
          {lines?.map((l, i) => (
            <p key={i} className="truncate text-quiet">
              {l}
            </p>
          ))}
        </Tooltip.Popup>
      </Tooltip.Positioner>
    </Tooltip.Portal>
  </Tooltip.Root>
)

export function Panel({
  open,
  title,
  note,
  onClose,
  children,
}: {
  open: boolean
  title: string
  note: string
  onClose(): void
  children: ReactNode
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Popup
          className={cx(
            'fixed inset-y-4 right-4 flex w-[25rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl bg-panel text-ink',
            'shadow-[0_0_0_1px_var(--panel-edge),0_24px_60px_-20px_rgb(0_0_0/0.5)] outline-none',
            'transition-[translate,opacity] duration-250 ease-settle data-[ending-style]:translate-x-6 data-[ending-style]:opacity-0 data-[starting-style]:translate-x-6 data-[starting-style]:opacity-0',
          )}
        >
          <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-4">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-title font-semibold">{title}</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-small text-quiet">{note}</Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Close"
              className="-mr-2 grid size-9 shrink-0 place-items-center rounded-control text-quiet transition-colors duration-150 hover:bg-field hover:text-ink"
            >
              <X size={18} aria-hidden="true" />
            </Dialog.Close>
          </header>
          <div className="flex-1 overflow-y-auto overscroll-contain px-6 pb-6">{children}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export const Group = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => {
  const id = useId()
  return (
    <section aria-labelledby={id} className="border-t border-line py-5 first:border-0 first:pt-1">
      <h3 id={id} className="font-semibold">
        {title}
      </h3>
      {note && <p className="mt-0.5 text-small text-pretty text-quiet">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

export function Toggle({
  label,
  note,
  on,
  onChange,
}: {
  label: string
  note?: string
  on: boolean
  onChange(on: boolean): void
}) {
  return (
    <label className="flex items-center justify-between gap-6 py-2">
      <span>
        <span className="block font-medium">{label}</span>
        {note && <span className="block text-small text-pretty text-quiet">{note}</span>}
      </span>
      <Switch.Root
        checked={on}
        onCheckedChange={onChange}
        aria-label={label}
        className="relative h-6 w-10 shrink-0 rounded-full bg-field-hover shadow-[inset_0_0_0_1px_var(--line)] transition-colors duration-150 data-[checked]:bg-solid"
      >
        <Switch.Thumb className="absolute top-1 left-1 size-4 rounded-full bg-quiet transition-[translate,background-color] duration-200 ease-settle data-[checked]:translate-x-4 data-[checked]:bg-on-solid" />
      </Switch.Root>
    </label>
  )
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange(v: T): void
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(v) => onChange(v as T)}
      className="flex gap-1 rounded-control bg-field p-1"
    >
      {options.map(([v, text]) => (
        <label
          key={v}
          className="relative flex-1 rounded-[0.4375rem] text-center text-small font-medium text-quiet transition-colors duration-150 has-[[data-checked]]:bg-panel has-[[data-checked]]:text-ink has-[[data-checked]]:shadow-[0_1px_2px_rgb(0_0_0/0.18)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink hover:text-ink"
        >
          <Radio.Root value={v} className="absolute inset-0 rounded-[0.4375rem] outline-none" />
          <span className="pointer-events-none relative block py-1.5">{text}</span>
        </label>
      ))}
    </RadioGroup>
  )
}

export function Pick<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange(v: T): void
}) {
  return (
    <Select.Root items={options} value={value} onValueChange={(v) => v !== null && onChange(v as T)}>
      <Select.Trigger
        aria-label={label}
        className="flex h-10 w-full items-center justify-between gap-3 rounded-control bg-field px-3.5 text-left transition-colors duration-150 hover:bg-field-hover"
      >
        <Select.Value className="truncate" />
        <Select.Icon>
          <ChevronDown size={16} className="text-quiet" aria-hidden="true" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner sideOffset={6} alignItemWithTrigger={false} className="z-10">
          <Select.Popup className="max-h-72 w-(--anchor-width) overflow-y-auto rounded-xl bg-panel p-1 text-ink shadow-[0_0_0_1px_var(--panel-edge),0_16px_40px_-12px_rgb(0_0_0/0.55)] outline-none transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0">
            {options.map((o) => (
              <Select.Item
                key={o.value}
                value={o.value}
                className="flex min-h-9 items-center justify-between gap-3 rounded-lg px-3 outline-none data-[highlighted]:bg-field"
              >
                <Select.ItemText className="truncate">{o.label}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check size={16} aria-hidden="true" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}

export const Range = ({
  label,
  value,
  onChange,
  onDone,
}: {
  label: string
  value: number
  onChange(v: number): void
  onDone(v: number): void
}) => (
  <Slider.Root
    value={value}
    onValueChange={(v) => onChange(v as number)}
    onValueCommitted={(v) => onDone(v as number)}
    className="flex items-center gap-4"
  >
    <Slider.Control className="flex h-8 flex-1 items-center">
      <Slider.Track className="relative h-1.5 w-full rounded-full bg-field-hover">
        <Slider.Indicator className="rounded-full bg-solid" />
        <Slider.Thumb
          aria-label={label}
          className="size-5 rounded-full bg-solid shadow-[0_0_0_3px_var(--panel)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-ink"
        />
      </Slider.Track>
    </Slider.Control>
    <Slider.Value className="w-10 text-right text-small text-quiet tabular-nums">
      {() => `${value}%`}
    </Slider.Value>
  </Slider.Root>
)
