import React, { useEffect, useId, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Button } from '../../components/controls/button/button';
import { I18nConsumer } from '../../components/i18n/i18n-context';
import type { ModelState } from '../../components/store/model-state';
import { styled } from '../../components/theme/styles';
import type { Dispatch } from '../../utils/actions/actions';
import { cancelComponentEdit, resolveComponentEdit } from './component-edits';

const Dialog = styled.dialog`
  max-width: min(32rem, 90vw);
  max-height: 80vh;
  overflow-y: auto;
  padding: 1.25rem;
  border: 1px solid ${({ theme }) => theme.color.graylight};
  border-radius: 0.5rem;
  background: ${({ theme }) => theme.color.background};
  color: ${({ theme }) => theme.font.color};
  &::backdrop {
    background: rgba(0, 0, 0, 0.35);
  }
  li {
    margin-bottom: 0.5rem;
  }
  select {
    display: block;
    max-width: 100%;
    margin-top: 0.35rem;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
`;

const REMOVE = 'remove:';
const interfaceOption = (id: string) => `interface:${id}`;
const key = (name: string) => `packages.ComponentDiagram.${name}`;

function ComponentEditPrompt({ pending }: { pending: NonNullable<ModelState['componentEditRequest']> }) {
  const dispatch = useDispatch<Dispatch>();
  const elements = useSelector((state: ModelState) => state.elements);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [choices, setChoices] = useState<Record<string, string>>({});
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const cancel = () => dispatch(cancelComponentEdit());
  const complete = pending.affected.every(({ id, alternatives }) => !alternatives.length || choices[id]);
  const apply = () => {
    const resolved = Object.fromEntries(
      pending.affected.map(({ id }) => {
        const value = choices[id];
        return [id, !value || value === REMOVE ? null : value.slice('interface:'.length)];
      }),
    );
    dispatch(resolveComponentEdit(resolved));
  };

  return (
    <I18nConsumer>
      {(i18n) => {
        if (!i18n) return null;
        const t = (name: string) => i18n.translate(key(name));
        return (
          <Dialog
            ref={ref}
            data-apollon-popup
            aria-labelledby={titleId}
            onCancel={(event) => {
              event.preventDefault();
              cancel();
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') event.stopPropagation();
            }}
          >
            <h3 id={titleId}>{t(pending.type === 'role' ? 'RoleChangeTitle' : 'BindingRemovalTitle')}</h3>
            <p>{t(pending.type === 'role' ? 'RoleChangeAffected' : 'BindingRemovalAffected')}</p>
            <ul>
              {pending.affected.map(({ id, label, alternatives }) => (
                <li key={id}>
                  {alternatives.length ? (
                    <label>
                      {label}
                      <select
                        value={choices[id] ?? ''}
                        onChange={(event) => setChoices({ ...choices, [id]: event.target.value })}
                      >
                        <option value="" disabled>
                          {t('ChooseBindingAction')}
                        </option>
                        <option value={REMOVE}>{t('RemoveConnector')}</option>
                        {alternatives.map((provided) => (
                          <option key={provided} value={interfaceOption(provided)}>
                            {t('RebindTo')} {elements[provided]?.name || provided}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    label
                  )}
                </li>
              ))}
            </ul>
            <footer>
              <Button color="link" onClick={cancel} autoFocus>
                {t('CancelEdit')}
              </Button>
              <Button onClick={apply} disabled={!complete}>
                {t(pending.type === 'role' ? 'ApplyRoleChange' : 'ApplyBindingRemoval')}
              </Button>
            </footer>
          </Dialog>
        );
      }}
    </I18nConsumer>
  );
}

export function ComponentEditDialog() {
  const pending = useSelector((state: ModelState) => state.componentEditRequest);
  return pending ? <ComponentEditPrompt pending={pending} /> : null;
}
