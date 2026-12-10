import * as React from 'react'
import { BrushCleaning, SquarePen } from 'lucide-react'

import { cn } from '@/lib/shared/utils'
import { designFocusClassName } from '@/components/design/design-classes'
import { designTypeClassName } from '@/components/design/design-type'

type TextareaWithValueTracker = HTMLTextAreaElement & {
  _valueTracker?: { setValue: (value: string) => void }
}

function textareaText(value: React.ComponentProps<'textarea'>['value']) {
  if (value == null) return ''
  return String(value)
}

function writeTextareaText(textarea: HTMLTextAreaElement, nextValue: string) {
  const previousValue = textarea.value
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  valueSetter?.call(textarea, nextValue)
  const tracker = (textarea as TextareaWithValueTracker)._valueTracker
  tracker?.setValue(previousValue)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Multiline field with the same fill, placeholder pen, and clear control as DesignInput. */
export const DesignTextarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<'textarea'>
>(function DesignTextarea(
  {
    className,
    disabled,
    readOnly,
    value,
    defaultValue,
    placeholder,
    onChange,
    rows = 4,
    ...props
  },
  ref,
) {
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const [uncontrolledText, setUncontrolledText] = React.useState(() => textareaText(defaultValue))
  const isControlled = value !== undefined
  const text = isControlled ? textareaText(value) : uncontrolledText
  const editable = !disabled && !readOnly
  const showPen = editable && text.length === 0 && placeholder != null && String(placeholder).length > 0
  const showClear = editable && text.length > 0

  function setTextareaElement(node: HTMLTextAreaElement | null) {
    textareaRef.current = node
    if (typeof ref === 'function') {
      ref(node)
      return
    }
    if (ref) ref.current = node
  }

  function handleChange(event: React.ChangeEvent<HTMLTextAreaElement>) {
    if (!isControlled) setUncontrolledText(event.target.value)
    onChange?.(event)
  }

  function clearField() {
    const textarea = textareaRef.current
    if (!textarea) return
    writeTextareaText(textarea, '')
  }

  return (
    <div className={cn('flex min-w-min max-w-full flex-col items-start gap-2', className)}>
      <div
        data-slot="design-textarea"
        data-status={text.length > 0 ? 'filled' : 'empty'}
        className={cn(
          'design-ui flex w-full min-w-min items-start gap-1 rounded-[16px] px-4 py-3',
          disabled
            ? 'bg-[var(--design-input-disabled-background)]'
            : 'bg-[var(--design-input-enabled-background)]',
        )}
      >
        <div className="relative min-w-12 flex-1">
          <textarea
            ref={setTextareaElement}
            {...props}
            value={value}
            defaultValue={defaultValue}
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
            rows={rows}
            data-slot="design-textarea-field"
            className={cn(
              'field-sizing-content w-full min-w-0 resize-none bg-transparent text-[var(--design-input-content)] outline-none disabled:cursor-not-allowed [unicode-bidi:isolate]',
              showPen
                ? 'placeholder:text-transparent'
                : 'placeholder:text-[var(--design-input-placeholder)]',
              designTypeClassName.addresses,
              designFocusClassName,
            )}
            onChange={handleChange}
          />
          {showPen ? (
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute top-0 left-0 flex w-full items-start gap-1 text-[var(--design-input-placeholder)]',
                designTypeClassName.addresses,
              )}
            >
              <span className="min-w-0">{placeholder}</span>
              <SquarePen className="size-6 shrink-0" />
            </span>
          ) : null}
        </div>
        {showClear ? (
          <button
            type="button"
            aria-label="Clear"
            className={cn(
              'inline-flex shrink-0 text-[var(--design-input-content)]',
              designFocusClassName,
            )}
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={clearField}
          >
            <BrushCleaning aria-hidden className="size-6" />
          </button>
        ) : null}
      </div>
    </div>
  )
})
