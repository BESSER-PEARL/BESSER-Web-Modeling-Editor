import { createTheme, type Theme } from "@mui/material/styles"

/**
 * MUI theme override that harmonises the inspector look
 * with the webapp's Tailwind/Radix design tokens (`packages/webapp/src/
 * components/ui/`).
 *
 * Approach B (style harmonization): keep MUI components but map their
 * spacing, radius, font, and colors to match Tailwind primitives so the
 * properties panel doesn't visually clash with the rest of the webapp.
 *
 * Tokens mirrored from `packages/webapp/src/components/ui/{input,select,
 * button}.tsx` and `tailwind.config.ts`:
 *
 * | Tailwind class | Reproduced as |
 * | --------------- | -------------- |
 * | `text-sm`       | 13px font size |
 * | `rounded-md`    | 6px borderRadius |
 * | `border-input`  | 1px solid var(--besser-gray) |
 * | `focus:ring-2 focus:ring-ring/20` | subtle blue glow on focus |
 * | `h-10` (inputs) | 36px control height (slightly tighter than 40px) |
 * | `px-3 py-2`     | matched via component overrides |
 *
 * Applied via a single `<ThemeProvider theme={inspectorTheme}>` in
 * `PropertiesPanel.tsx`. The base WME canvas is intentionally NOT wrapped
 * — only the inspector panel needs the Tailwind-aligned styling.
 */
export const inspectorTheme: Theme = createTheme({
  // Align border radius with Tailwind `rounded-md` (6px,
  // i.e. `--radius - 2px` from the webapp's `:root` where `--radius =
  // 0.85rem ≈ 13.6px`; we use the more conservative shadcn convention).
  shape: {
    borderRadius: 8,
  },
  typography: {
    // Switch to the webapp's preferred sans stack so the
    // panel inherits the same letterforms Tailwind uses everywhere else.
    fontFamily:
      'var(--font-ui, "Inter Variable"), ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    // Tailwind `text-sm` is 14px / 1.25rem; inspector controls are dense
    // so we go one notch tighter (13px).
    fontSize: 13,
    body1: { fontSize: "0.8125rem" },
    body2: { fontSize: "0.75rem" },
    button: { textTransform: "none", fontWeight: 500 },
  },
  palette: {
    // MUI palette fields go through `decomposeColor` which only accepts
    // literal color values (#nnn, #nnnnnn, rgb(), rgba(), hsl(), hsla(),
    // color()) — CSS `var()` is rejected at runtime. Use the same hex
    // values that the `--besser-*` variables fall back to in the consuming
    // styleOverride blocks below; the resulting palette renders correctly
    // and the styleOverrides keep on resolving the live CSS variable for
    // dynamic theme switching.
    primary: {
      main: "#35798c",
    },
    text: {
      primary: "#0f172a",
      secondary: "#495057",
    },
    background: {
      paper: "#ffffff",
      default: "#ffffff",
    },
    divider: "#e9ecef",
  },
  components: {
    // ---- Inputs --------------------------------------------------------
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          fontSize: "0.8125rem",
          backgroundColor: "var(--besser-background, #ffffff)",
          // Match webapp `border-input` (1px solid var(--input)).
          "& .MuiOutlinedInput-notchedOutline": {
            borderColor: "var(--besser-gray, #e9ecef)",
            borderWidth: "1px",
          },
          "&:hover .MuiOutlinedInput-notchedOutline": {
            borderColor:
              "color-mix(in srgb, var(--besser-primary-contrast, #0f172a) 22%, transparent)",
          },
          // Tailwind: focus-visible:ring-2 ring-ring/20 — translate to a
          // subtle 2px primary-tinted glow plus a primary border.
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
            borderColor: "var(--besser-primary, #35798c)",
            borderWidth: "1px",
            boxShadow:
              "0 0 0 2px color-mix(in srgb, var(--besser-primary, #35798c) 20%, transparent)",
          },
        },
        input: {
          // 32px controls, like the app's inputs and selects.
          padding: "6.5px 10px",
          fontSize: "0.8125rem",
          color: "var(--besser-primary-contrast, #0f172a)",
        },
        sizeSmall: {
          fontSize: "0.8125rem",
        },
      },
    },
    MuiInputBase: {
      styleOverrides: {
        root: {
          fontSize: "0.8125rem",
        },
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        root: {
          fontSize: "0.8125rem",
          color: "var(--besser-gray-variant, #495057)",
          "&.Mui-focused": {
            color: "var(--besser-primary, #35798c)",
          },
        },
        sizeSmall: { fontSize: "0.8125rem" },
      },
    },
    MuiTextField: {
      defaultProps: { size: "small", variant: "outlined" },
    },
    MuiFormControl: {
      defaultProps: { size: "small" },
    },
    MuiFormHelperText: {
      styleOverrides: {
        root: { fontSize: "0.7rem", marginTop: 2 },
      },
    },

    // ---- Select --------------------------------------------------------
    MuiSelect: {
      defaultProps: { size: "small" },
      styleOverrides: {
        select: {
          padding: "8px 12px",
          fontSize: "0.8125rem",
        },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          fontSize: "0.8125rem",
          paddingTop: 6,
          paddingBottom: 6,
          // Tailwind `focus:bg-accent` analogue — soft background on hover.
          "&:hover": {
            backgroundColor:
              "color-mix(in srgb, var(--besser-primary, #35798c) 8%, transparent)",
          },
          "&.Mui-selected": {
            backgroundColor:
              "color-mix(in srgb, var(--besser-primary, #35798c) 14%, transparent)",
          },
        },
      },
    },
    MuiMenu: {
      // Menus portal to <body>; the class lets hosts scope tokens to them.
      defaultProps: { className: "besser-inspector-portal" },
      styleOverrides: {
        paper: {
          borderRadius: 8,
          border: "1px solid var(--besser-gray, #e9ecef)",
          boxShadow:
            "0 8px 24px -6px rgba(15, 23, 42, 0.16), 0 2px 6px -2px rgba(15, 23, 42, 0.08)",
        },
      },
    },

    // ---- Buttons -------------------------------------------------------
    // Ripples read as Material, not as the host app; focus rings come from
    // `.Mui-focusVisible` in app.css instead.
    MuiButtonBase: {
      defaultProps: { disableRipple: true },
    },
    MuiButton: {
      defaultProps: { disableElevation: true, size: "small" },
      styleOverrides: {
        root: {
          borderRadius: 6,
          textTransform: "none",
          fontSize: "0.8125rem",
          fontWeight: 500,
          padding: "5px 12px",
          transition:
            "background-color 150ms ease-out, border-color 150ms ease-out, color 150ms ease-out, transform 120ms cubic-bezier(0.23, 1, 0.32, 1)",
          "&:active": { transform: "scale(0.97)" },
          "@media (prefers-reduced-motion: reduce)": {
            "&:active": { transform: "none" },
          },
        },
        containedPrimary: {
          backgroundColor: "var(--besser-primary, #35798c)",
          color: "var(--besser-background, #ffffff)",
          "&:hover": {
            backgroundColor:
              "color-mix(in srgb, var(--besser-primary, #35798c) 88%, var(--besser-primary-contrast, #0f172a))",
          },
        },
        textPrimary: {
          color: "var(--besser-primary, #35798c)",
          "&:hover": {
            backgroundColor:
              "color-mix(in srgb, var(--besser-primary, #35798c) 8%, transparent)",
          },
        },
        outlined: {
          borderColor: "var(--besser-gray, #e9ecef)",
          color: "var(--besser-primary-contrast, #0f172a)",
          "&:hover": {
            borderColor:
              "color-mix(in srgb, var(--besser-primary-contrast, #0f172a) 22%, transparent)",
            backgroundColor:
              "color-mix(in srgb, var(--besser-primary-contrast, #0f172a) 5%, transparent)",
          },
        },
      },
    },
    MuiIconButton: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: {
          borderRadius: 6,
          padding: 4,
          color: "color-mix(in srgb, var(--besser-primary-contrast, #0f172a) 58%, transparent)",
          transition:
            "background-color 150ms ease-out, color 150ms ease-out, transform 120ms cubic-bezier(0.23, 1, 0.32, 1)",
          "&:hover": {
            color: "var(--besser-primary-contrast, #0f172a)",
            backgroundColor:
              "color-mix(in srgb, var(--besser-primary-contrast, #0f172a) 6%, transparent)",
          },
          "&:active": { transform: "scale(0.97)" },
          "& svg": { fill: "currentColor" },
        },
      },
    },

    // ---- Checkbox / Radio ---------------------------------------------
    MuiCheckbox: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: {
          padding: 4,
          color: "var(--besser-gray-variant, #6b7280)",
          "&.Mui-checked": {
            // Match Tailwind `accent-primary` — solid primary color, no
            // purple MUI default.
            color: "var(--besser-primary, #35798c)",
          },
        },
      },
    },
    MuiRadio: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: {
          padding: 4,
          color: "var(--besser-gray-variant, #6b7280)",
          "&.Mui-checked": {
            color: "var(--besser-primary, #35798c)",
          },
        },
      },
    },
    MuiSwitch: {
      defaultProps: { size: "small" },
    },
    MuiFormControlLabel: {
      styleOverrides: {
        label: {
          fontSize: "0.8125rem",
          color: "var(--besser-primary-contrast, #0f172a)",
        },
      },
    },

    // ---- Tooltip / Chip / Divider -------------------------------------
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          fontSize: "0.75rem",
          fontWeight: 500,
          // Inverse surface: foreground as background, background as text,
          // so the tooltip reads in both light and dark themes.
          backgroundColor: "var(--besser-primary-contrast, #0f172a)",
          color: "var(--besser-background, #ffffff)",
          borderRadius: 6,
          padding: "4px 8px",
        },
        arrow: {
          color: "var(--besser-primary-contrast, #0f172a)",
        },
      },
    },
    MuiChip: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: {
          borderRadius: 4,
          fontSize: "0.7rem",
          height: 22,
        },
      },
    },
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: "var(--besser-gray, #e9ecef)",
        },
      },
    },

    // ---- Containers / Stacks -----------------------------------------
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
          backgroundColor: "var(--besser-background, #ffffff)",
          // palette.text.primary is a fixed hex; follow the theme instead.
          color: "var(--besser-primary-contrast, #0f172a)",
        },
      },
    },
    MuiStack: {
      defaultProps: {
        // Slightly tighter default gap — most inspector rows want 8px,
        // not the MUI default 16px.
        spacing: 1,
      },
    },
    MuiList: {
      styleOverrides: {
        root: { paddingTop: 4, paddingBottom: 4 },
      },
    },
  },
})
