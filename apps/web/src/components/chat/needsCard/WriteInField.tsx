/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/needs-card): the field for own words, in the card and in the needs_you panel.
import type { RefObject } from "react";

import { Input } from "../../ui/input";

export function WriteInField(props: {
  readonly label: string | null;
  readonly placeholder: string;
  readonly value: string;
  readonly disabled: boolean;
  /** True from the click that opens it until it has the focus. One that opens without a click takes none. */
  readonly isClickedRef: RefObject<boolean>;
  readonly onChange: (value: string) => void;
  /** Enter. */
  readonly onDone: () => void;
  /** Escape. */
  readonly onClose: () => void;
}) {
  const { isClickedRef } = props;
  return (
    <Input
      ref={(field: HTMLInputElement | null) => {
        if (!field || !isClickedRef.current) return;
        isClickedRef.current = false;
        field.focus();
      }}
      readOnly={props.disabled}
      size="sm"
      aria-label={`Your answer${props.label === null ? "" : ` to ${props.label}`}`}
      placeholder={props.placeholder}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        // Also while disabled: the message box's form around the panel would send its own draft.
        if (event.key === "Enter") event.preventDefault();
        if (props.disabled) return;
        if (event.key === "Enter") {
          props.onDone();
        } else if (event.key === "Escape") {
          event.stopPropagation();
          props.onClose();
        }
      }}
    />
  );
}
