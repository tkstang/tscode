/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/space-dots): the dot settings, shared by the Space drop-down and Settings.
import { useId } from "react";

import { Radio, RadioGroup } from "../../ui/radio-group";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";
import type { SpaceDotSettings } from "./spaceDots.logic";

function Choice<K extends keyof SpaceDotSettings>(props: {
  readonly title: string;
  readonly setting: K;
  readonly options: ReadonlyArray<{ readonly value: SpaceDotSettings[K]; readonly label: string }>;
}) {
  const titleId = useId();
  const value = useSidebarSpacesStore((state) => state[props.setting]);
  const setDotSettings = useSidebarSpacesStore((state) => state.setDotSettings);
  return (
    <div className="flex flex-col gap-2">
      <span id={titleId} className="text-xs font-medium text-muted-foreground">
        {props.title}
      </span>
      <RadioGroup
        aria-labelledby={titleId}
        value={value}
        onValueChange={(next) => setDotSettings({ [props.setting]: next })}
      >
        {props.options.map((option) => (
          <label key={option.value} className="flex cursor-pointer items-center gap-2 text-sm">
            <Radio value={option.value} />
            {option.label}
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}

/** dec_mb35ecij43j5 */
export function SpaceDotChoices() {
  return (
    <div className="flex flex-col gap-4">
      <Choice
        title="The Space you're in"
        setting="openDot"
        options={[
          { value: "icon", label: "Its icon or color" },
          { value: "plain", label: "Plain dot" },
        ]}
      />
      <Choice
        title="Temporary Spaces"
        setting="temporaryDots"
        options={[
          { value: "needed", label: "Dot when open or needs input" },
          { value: "always", label: "Always a dot" },
        ]}
      />
    </div>
  );
}
