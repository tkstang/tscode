import { useId, type SVGProps } from "react";

const head =
  "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z";

export function SuperpinIcon(props: SVGProps<SVGSVGElement>) {
  const mask = useId();
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
    >
      <mask id={mask}>
        <rect width="24" height="24" fill="var(--color-white)" />
        <g
          transform="translate(2.4 .4) scale(.8)"
          fill="var(--color-black)"
          stroke="var(--color-black)"
          strokeWidth="5"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          <path d="M12 17v6" />
          <path d={head} />
        </g>
      </mask>
      <path
        mask={`url(#${mask})`}
        className="fill-destructive"
        d="M8.5 5.5C5 9 2.5 14 1.2 21c3.6-1.2 7.2-1.2 10.8 0 3.6-1.2 7.2-1.2 10.8 0C21.5 14 19 9 15.5 5.5z"
      />
      <g
        transform="translate(2.4 .4) scale(.8)"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path d="M12 17v5" />
        <path d={head} />
      </g>
    </svg>
  );
}
