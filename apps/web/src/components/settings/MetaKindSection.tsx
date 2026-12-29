/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/meta-kind-icons): Settings › TS Code › Metas › Thread list.
import {
  KIND_PLACES,
  KIND_SEPARATORS,
  KIND_WRAPPERS,
  type KindStyle,
  kindWords,
  META_KINDS,
} from "@tscode/shared/metas-view";

import { KindIcon, KindWords } from "../sidebar/metas/MetaKindMark";
import {
  KIND_ICON_COLORS,
  KIND_ICON_SIZES,
  KIND_LABELS,
  oneOf,
  setMetasView,
  useMetasViewStore,
} from "../sidebar/metas/metasViewStore";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SettingsSection } from "./settingsLayout";

const LABELS = { icon: "Icon", word: "Word", none: "None" } as const;
const PLACES = { after: "After the name", before: "Before the name" } as const;
const SIZES = { small: "Small", medium: "Medium", large: "Large" } as const;
const COLORS = { normal: "Normal", muted: "Muted" } as const;
const NOTES = {
  icon: "A name that already says “(Area)” or the like shows without it. The thread’s own name stays as it is.",
  word: "A name that already says the word shows it once, in this style. The thread’s own name stays as it is.",
  none: "Names show just as you typed them.",
} as const;
const STYLE_GROUPS = [
  ["Around it", KIND_WRAPPERS],
  ["Between", KIND_SEPARATORS],
] as const;
const EXAMPLES = { area: "Bakery", project: "Oven", mission: "Fair", portfolio: "Shops" } as const;
const ROW =
  "flex flex-wrap items-center justify-between gap-3 border-t p-3 text-sm first:border-t-0";

export function MetaKindSection() {
  const { kindLabel, kindPlace, kindStyle, kindIconSize, kindIconColor } = useMetasViewStore();
  const written = (style: KindStyle) => {
    const words = kindWords("area", style, kindPlace);
    return kindPlace === "before" ? `${words}Bakery` : `Bakery${words}`;
  };
  return (
    <SettingsSection
      id="metas-kind"
      title="Thread list"
      description="A thread that leads an area, project, mission or portfolio can say so beside its name. Saved on this device."
    >
      <div className={ROW}>
        Kind of Meta
        <ToggleGroup
          aria-label="Kind of Meta"
          value={[kindLabel]}
          onValueChange={([next]) => {
            if (next) setMetasView({ kindLabel: oneOf(KIND_LABELS, next) });
          }}
        >
          {KIND_LABELS.map((option) => (
            <Toggle key={option} value={option}>
              {LABELS[option]}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
      {kindLabel === "none" ? null : (
        <div className={ROW}>
          Position
          <ToggleGroup
            aria-label="Position"
            value={[kindPlace]}
            onValueChange={([next]) => {
              if (next) setMetasView({ kindPlace: oneOf(KIND_PLACES, next) });
            }}
          >
            {KIND_PLACES.map((option) => (
              <Toggle key={option} value={option}>
                {PLACES[option]}
              </Toggle>
            ))}
          </ToggleGroup>
        </div>
      )}
      {kindLabel === "icon" ? (
        <>
          <div className={ROW}>
            Icon size
            <ToggleGroup
              aria-label="Icon size"
              value={[kindIconSize]}
              onValueChange={([next]) => {
                if (next) setMetasView({ kindIconSize: oneOf(KIND_ICON_SIZES, next) });
              }}
            >
              {KIND_ICON_SIZES.map((option) => (
                <Toggle key={option} value={option}>
                  {SIZES[option]}
                </Toggle>
              ))}
            </ToggleGroup>
          </div>
          <div className={ROW}>
            Icon color
            <ToggleGroup
              aria-label="Icon color"
              value={[kindIconColor]}
              onValueChange={([next]) => {
                if (next) setMetasView({ kindIconColor: oneOf(KIND_ICON_COLORS, next) });
              }}
            >
              {KIND_ICON_COLORS.map((option) => (
                <Toggle key={option} value={option}>
                  {COLORS[option]}
                </Toggle>
              ))}
            </ToggleGroup>
          </div>
        </>
      ) : kindLabel === "word" ? (
        <div className={ROW}>
          Style
          <Select
            value={kindStyle}
            onValueChange={(next) => {
              if (next) setMetasView({ kindStyle: next });
            }}
          >
            <SelectTrigger size="sm" className="w-40 shrink-0" aria-label="Style">
              <SelectValue>{written(kindStyle)}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {STYLE_GROUPS.map(([name, styles]) => (
                <SelectGroup key={name}>
                  <SelectGroupLabel>{name}</SelectGroupLabel>
                  {styles.map((style) => (
                    <SelectItem hideIndicator key={style} value={style}>
                      {written(style)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectPopup>
          </Select>
        </div>
      ) : null}
      <div className="flex flex-col gap-2 border-t p-3 text-sm">
        {kindLabel === "none" ? null : (
          <div aria-label="Example" role="group" className="flex flex-wrap gap-x-6 gap-y-1">
            {META_KINDS.map((kind) => (
              <span key={kind} className="flex items-center gap-1.5 font-medium">
                <KindIcon kind={kind} at="before" />
                <span>
                  <KindWords kind={kind} at="before" />
                  {EXAMPLES[kind]}
                  <KindWords kind={kind} at="after" />
                </span>
                <KindIcon kind={kind} at="after" />
              </span>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">{NOTES[kindLabel]}</p>
      </div>
    </SettingsSection>
  );
}
