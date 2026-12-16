/**
 * The toast a `?buml=` import shows when the file may be in a private
 * repository and the user has never connected GitHub: one Connect button.
 */
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';
import i18n from '../../shared/i18n';

export const BUML_CONNECT_TOAST_ID = 'buml-import-connect';

export const showBumlConnectToast = (onConnect: () => void): void => {
  toast.info(
    ({ closeToast }) => (
      <div className="flex flex-col items-start gap-2">
        <p>{i18n.t('github.toasts.privateFileConnect')}</p>
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            closeToast?.();
            onConnect();
          }}
        >
          {i18n.t('github.toasts.connectToOpenFile')}
        </Button>
      </div>
    ),
    { toastId: BUML_CONNECT_TOAST_ID, autoClose: false, closeOnClick: false },
  );
};
