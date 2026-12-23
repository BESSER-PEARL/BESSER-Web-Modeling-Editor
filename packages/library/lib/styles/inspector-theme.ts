import { createTheme, type Theme } from "@mui/material/styles"

/** The host's tokens (the webapp maps them in `styles.css`); app.css holds the defaults. */
const fontSizeSm = "var(--besser-font-size-sm, 0.8125rem)"
const fontSizeXs = "var(--besser-font-size-xs, 0.75rem)"
const radius = "var(--besser-radius, 8px)"

/**
 * MUI theme for the properties panel: MUI's components in the look of the
 * webapp's Tailwind/Radix ones (`packages/webapp/src/components/ui/`).
 * Colours, type sizes, radius and shadow come from the `--besser-*` tokens,
 * so the panel switches theme with the canvas and the app.
 *
 * Applied via a single `<ThemeProvider theme={inspectorTheme}>` in
 * `PropertiesPanel.tsx`. The canvas is intentionally not wrapped.
 */
export const inspectorTheme: Theme = createTheme({
  // MUI computes with this number, so it is the literal value of `radius`.
  shape: {
    borderRadius: 8,
  },
  typography: {
    // Switch to the webapp's preferred sans stack so the
    // panel inherits the same letterforms Tailwind uses everywhere else.
    fontFamily:
      'var(--font-geist-sans, "Sora"), ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    // A number for MUI's own arithmetic; the text sizes below follow the tokens.
    fontSize: 13,
    body1: { fontSize: fontSizeSm },
    body2: { fontSize: fontSizeXs },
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
          borderRadius: radius,
          fontSize: fontSizeSm,
          backgroundColor: "var(--besser-background, #ffffff)",
          // Match webapp `border-input` (1px solid hsl(var(--input))).
          "& .MuiOutlinedInput-notchedOutline": {
            borderColor: "var(--besser-gray, #e9ecef)",
            borderWidth: "1px",
          },
          "&:hover .MuiOutlinedInput-notchedOutline": {
            borderColor: "var(--besser-gray-variant, #adb5bd)",
          },
          // Tailwind: focus-visible:ring-2 ring-ring/20 — translate to a
          // subtle 2px primary-tinted glow plus a primary border.
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
            borderColor: "var(--besser-primary, #35798c)",
            borderWidth: "1px",
            boxShadow:
              "0 0 0 3px color-mix(in srgb, var(--besser-primary, #35798c) 12%, transparent)",
          },
        },
        input: {
          padding: "8px 12px",
          fontSize: fontSizeSm,
          color: "var(--besser-primary-contrast, #0f172a)",
        },
        sizeSmall: {
          fontSize: fontSizeSm,
        },
      },
    },
    MuiInputBase: {
      styleOverrides: {
        root: {
          fontSize: fontSizeSm,
        },
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        root: {
          fontSize: fontSizeSm,
          color: "var(--besser-gray-variant, #495057)",
          "&.Mui-focused": {
            color: "var(--besser-primary, #35798c)",
          },
        },
        sizeSmall: { fontSize: fontSizeSm },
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
        root: {
          fontSize: "0.7rem",
          marginTop: 2,
          color: "var(--besser-gray-variant, #495057)",
          "&.Mui-disabled": { color: "var(--besser-gray-variant, #495057)" },
          "&.Mui-error": { color: "var(--besser-danger, #dc2626)" },
        },
      },
    },

    // ---- Select --------------------------------------------------------
    MuiSelect: {
      defaultProps: { size: "small" },
      styleOverrides: {
        select: {
          padding: "8px 12px",
          fontSize: fontSizeSm,
        },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          fontSize: fontSizeSm,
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
          // Headings of a menu ("── classes ──") are disabled items: MUI fades them to 38%.
          "&.Mui-disabled": {
            opacity: 1,
            color: "var(--besser-gray-variant, #495057)",
          },
        },
      },
    },
    MuiMenu: {
      // Menus portal to <body>; the class lets hosts scope tokens to them.
      defaultProps: { className: "besser-inspector-portal" },
      styleOverrides: {
        paper: {
          borderRadius: radius,
          border: "1px solid var(--besser-gray, #e9ecef)",
          boxShadow: "var(--besser-chrome-shadow)",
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
          borderRadius: radius,
          textTransform: "none",
          fontSize: fontSizeSm,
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
          borderRadius: radius,
          padding: 4,
          color: "var(--besser-gray-variant, #495057)",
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
          fontSize: fontSizeSm,
          color: "var(--besser-primary-contrast, #0f172a)",
          // MUI's own disabled grey is fixed, and vanishes on a dark surface.
          "&.Mui-disabled": { color: "var(--besser-gray-variant, #495057)" },
        },
      },
    },

    // ---- Tooltip / Chip / Divider -------------------------------------
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          fontSize: fontSizeXs,
          fontWeight: 500,
          // Inverse surface: foreground as background, background as text,
          // so the tooltip reads in both light and dark themes.
          backgroundColor: "var(--besser-primary-contrast, #0f172a)",
          color: "var(--besser-background, #ffffff)",
          borderRadius: radius,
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
