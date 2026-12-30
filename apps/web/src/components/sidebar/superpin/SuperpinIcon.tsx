import { useId, type SVGProps } from "react";

import { type SuperpinIconName, useSuperpinIcon } from "./superpinIconChoice";

const PIN =
  "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z";

/** What is behind the pin, where the pin and `gap` around it are cut out. */
const BACKDROPS = {
  cape: {
    at: "translate(-3.4 .2) scale(.9)",
    gap: 5,
    shape: (
      <path
        opacity=".5"
        stroke="none"
        d="M8 4.6C13.5 4.6 15.5 7.2 19.4 7.4 19.6 12 21.4 16.8 24 20.4 19.6 19 17.4 21.8 13.6 20.2 11 19.2 9 18 8 17z"
      />
    ),
  },
  emblem: {
    at: "translate(4.6 1.9) scale(.62)",
    gap: 2,
    shape: <path d="M6.6 2h10.8L23 8.6 12 22.4 1 8.6z" />,
  },
};

export function SuperpinGlyph({
  icon,
  ...props
}: SVGProps<SVGSVGElement> & { readonly icon: SuperpinIconName }) {
  const mask = useId();
  const backdrop = icon === "cape" || icon === "emblem" ? BACKDROPS[icon] : null;
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
    >
      {backdrop ? (
        <>
          <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
            <rect width="24" height="24" fill="var(--color-white)" stroke="none" />
            <path
              d={PIN}
              transform={backdrop.at}
              fill="var(--color-black)"
              stroke="var(--color-black)"
              strokeWidth={backdrop.gap}
            />
          </mask>
          <g mask={`url(#${mask})`}>{backdrop.shape}</g>
        </>
      ) : null}
      {icon === "crown" ? (
        <path
          transform="translate(-.96 .9) scale(1.08)"
          d="M12 13v5.2M3.5 3.6 8 7.4 12 2l4 5.4 4.5-3.8-2 9h-13z"
        />
      ) : icon === "emblem" ? null : (
        <path d={PIN} transform={backdrop?.at} />
      )}
    </svg>
  );
}

/** Custom (tkstang/superpin): the mark of a superpin, as chosen in Settings → TS Code → Sidebar. */
export function SuperpinIcon(props: SVGProps<SVGSVGElement>) {
  const [icon] = useSuperpinIcon();
  return <SuperpinGlyph icon={icon} {...props} />;
}
