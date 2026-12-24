import { useEffect, useState } from "react"
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  MenuItem,
  TextField,
} from "@mui/material"
import { useComponentEdits } from "@/hooks/useComponentEdits"
import { useDiagramStore } from "@/store/context"
import { useTranslation } from "@/i18n"

const REMOVE = "remove:"
const key = (name: string) => `packages.ComponentDiagram.${name}`

/** Confirms a Component role change or an edit that breaks interface bindings. */
export const ComponentEditDialog = () => {
  const { t } = useTranslation()
  const { request, resolve, cancel } = useComponentEdits()
  const nodes = useDiagramStore((state) => state.nodes)
  const undoManager = useDiagramStore((state) => state.undoManager)
  const [choices, setChoices] = useState<Record<string, string>>({})
  const pending = !!request
  // develop closes the request when an undo, redo or remote change replaces the state it was planned on.
  useEffect(() => {
    if (!pending || !undoManager) return
    const doc = undoManager.doc
    const onTransaction = (transaction: { origin: unknown }) => {
      if (transaction.origin === undoManager || transaction.origin === "remote") {
        setChoices({})
        cancel()
      }
    }
    doc.on("afterTransaction", onTransaction)
    return () => doc.off("afterTransaction", onTransaction)
  }, [pending, undoManager, cancel])
  if (!request) return null

  const role = request.type === "role"
  const complete = request.affected.every(({ id, alternatives }) => !alternatives.length || choices[id])
  const nameOf = (id: string) => (nodes.find((n) => n.id === id)?.data?.name as string | undefined) || id
  const close = () => {
    setChoices({})
    cancel()
  }
  const apply = () => {
    const resolved = Object.fromEntries(
      request.affected.map(({ id }) => {
        const value = choices[id]
        return [id, !value || value === REMOVE ? null : value]
      })
    )
    setChoices({})
    resolve(resolved)
  }

  return (
    <Dialog open onClose={close} aria-labelledby="component-edit-title" maxWidth="sm" fullWidth>
      <DialogTitle id="component-edit-title">
        {t(key(role ? "RoleChangeTitle" : "BindingRemovalTitle"))}
      </DialogTitle>
      <DialogContent>
        <DialogContentText>{t(key(role ? "RoleChangeAffected" : "BindingRemovalAffected"))}</DialogContentText>
        <ul>
          {request.affected.map(({ id, label, alternatives }) => (
            <li key={id}>
              {alternatives.length ? (
                <TextField
                  select
                  fullWidth
                  size="small"
                  margin="dense"
                  label={label}
                  value={choices[id] ?? ""}
                  onChange={(event) => setChoices({ ...choices, [id]: event.target.value })}
                  helperText={choices[id] ? undefined : t(key("ChooseBindingAction"))}
                >
                  <MenuItem value={REMOVE}>{t(key("RemoveConnector"))}</MenuItem>
                  {alternatives.map((provided) => (
                    <MenuItem key={provided} value={provided}>
                      {t(key("RebindTo"))} {nameOf(provided)}
                    </MenuItem>
                  ))}
                </TextField>
              ) : (
                label
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} autoFocus>
          {t(key("CancelEdit"))}
        </Button>
        <Button variant="contained" onClick={apply} disabled={!complete}>
          {t(key(role ? "ApplyRoleChange" : "ApplyBindingRemoval"))}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
