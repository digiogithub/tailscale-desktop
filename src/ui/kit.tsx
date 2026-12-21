// Design tokens and small building blocks. GPUI does not inherit text colour,
// so every <text> here sets one explicitly.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { StyleDesc } from "@gpuix/react";

export const C = {
  bg: "#0d1117",
  panel: "#151b23",
  panel2: "#1c2430",
  border: "#2a3441",
  text: "#e6edf3",
  muted: "#9aa7b4",
  faint: "#6b7785",
  accent: "#4c8dff",
  accentHover: "#6aa1ff",
  green: "#3fb950",
  yellow: "#d29922",
  red: "#f85149",
  purple: "#a371f7",
  cyan: "#39c5cf",
} as const;

export const MONO = "DejaVu Sans Mono";

export function T(props: {
  children: ReactNode;
  color?: string;
  size?: number;
  weight?: number;
  mono?: boolean;
  style?: StyleDesc;
}) {
  return (
    <text
      style={{
        color: props.color ?? C.text,
        fontSize: props.size ?? 13,
        fontWeight: props.weight ?? 400,
        ...(props.mono ? { fontFamily: MONO } : {}),
        ...props.style,
      }}
    >
      {props.children}
    </text>
  );
}

export function Row(props: { children: ReactNode; gap?: number; style?: StyleDesc }) {
  return (
    <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: props.gap ?? 8, ...props.style }}>
      {props.children}
    </div>
  );
}

export function Col(props: { children: ReactNode; gap?: number; style?: StyleDesc }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: props.gap ?? 8, ...props.style }}>{props.children}</div>
  );
}

export function Card(props: { children: ReactNode; style?: StyleDesc }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: 16,
        backgroundColor: C.panel,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: C.border,
        ...props.style,
      }}
    >
      {props.children}
    </div>
  );
}

export type BtnVariant = "primary" | "default" | "danger" | "ghost";

export function Btn(props: {
  label: string;
  onClick: () => void;
  variant?: BtnVariant;
  disabled?: boolean;
  small?: boolean;
  testId?: string;
}) {
  const v = props.variant ?? "default";
  const bg = v === "primary" ? C.accent : v === "danger" ? "#3a1d1f" : v === "ghost" ? "transparent" : C.panel2;
  const hover = v === "primary" ? C.accentHover : v === "danger" ? "#5a2326" : "#26303d";
  const fg = v === "primary" ? "#ffffff" : v === "danger" ? C.red : C.text;
  return (
    <div
      testId={props.testId}
      role="button"
      aria-label={props.label}
      onClick={() => !props.disabled && props.onClick()}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        paddingLeft: props.small ? 8 : 14,
        paddingRight: props.small ? 8 : 14,
        paddingTop: props.small ? 3 : 7,
        paddingBottom: props.small ? 3 : 7,
        borderRadius: 6,
        backgroundColor: bg,
        borderWidth: v === "default" || v === "ghost" ? 1 : 0,
        borderColor: C.border,
        opacity: props.disabled ? 0.45 : 1,
        cursor: props.disabled ? "not-allowed" : "pointer",
        hover: props.disabled ? {} : { backgroundColor: hover },
      }}
    >
      <T color={fg} size={props.small ? 12 : 13} weight={600}>
        {props.label}
      </T>
    </div>
  );
}

/** Button that asks for a second click before running (for disruptive actions). */
export function ConfirmBtn(props: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  variant?: BtnVariant;
  disabled?: boolean;
  testId?: string;
}) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return (
    <Btn
      testId={props.testId}
      label={armed ? props.confirmLabel : props.label}
      variant={armed ? "danger" : props.variant}
      disabled={props.disabled}
      onClick={() => {
        if (armed) {
          setArmed(false);
          props.onConfirm();
        } else {
          setArmed(true);
          timer.current = setTimeout(() => setArmed(false), 4000);
        }
      }}
    />
  );
}

export function Pill(props: { label: string; color: string; bg?: string }) {
  return (
    <div
      style={{
        paddingLeft: 8,
        paddingRight: 8,
        paddingTop: 2,
        paddingBottom: 2,
        borderRadius: 999,
        backgroundColor: props.bg ?? C.panel2,
        borderWidth: 1,
        borderColor: C.border,
      }}
    >
      <T color={props.color} size={11} weight={600}>
        {props.label}
      </T>
    </div>
  );
}

export function Dot(props: { color: string; size?: number }) {
  const s = props.size ?? 8;
  return <div style={{ width: s, height: s, borderRadius: s, backgroundColor: props.color, flexShrink: 0 }} />;
}

export function Toggle(props: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <div
      testId={props.testId}
      role="switch"
      aria-label={props.label}
      aria-selected={props.value}
      onClick={() => !props.disabled && props.onChange(!props.value)}
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        padding: 12,
        borderRadius: 8,
        cursor: props.disabled ? "not-allowed" : "pointer",
        opacity: props.disabled ? 0.5 : 1,
        hover: { backgroundColor: C.panel2 },
      }}
    >
      <div
        style={{
          width: 36,
          height: 20,
          borderRadius: 10,
          padding: 2,
          display: "flex",
          flexDirection: "row",
          justifyContent: props.value ? "flex-end" : "flex-start",
          backgroundColor: props.value ? C.accent : "#3b4552",
          flexShrink: 0,
        }}
      >
        <div style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: "#ffffff" }} />
      </div>
      <Col gap={2} style={{ flexGrow: 1, flexShrink: 1 }}>
        <T weight={600}>{props.label}</T>
        <T color={C.muted} size={12}>
          {props.hint}
        </T>
      </Col>
    </div>
  );
}

/** Clickable monospace value that copies itself. */
export function Copyable(props: { value: string; onCopy: (v: string) => void; size?: number; color?: string }) {
  return (
    <div
      role="button"
      aria-label={`Copy ${props.value}`}
      onClick={() => props.onCopy(props.value)}
      style={{
        paddingLeft: 6,
        paddingRight: 6,
        paddingTop: 2,
        paddingBottom: 2,
        borderRadius: 4,
        cursor: "pointer",
        hover: { backgroundColor: "#26303d" },
      }}
    >
      <T mono size={props.size ?? 12} color={props.color ?? C.text}>
        {props.value}
      </T>
    </div>
  );
}

export function SectionTitle(props: { children: ReactNode; right?: ReactNode }) {
  return (
    <Row style={{ justifyContent: "space-between" }}>
      <T size={12} weight={700} color={C.muted}>
        {props.children}
      </T>
      {props.right}
    </Row>
  );
}
