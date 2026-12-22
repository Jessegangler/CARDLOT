// The end of every form on the Consignment page: what is wrong, Save and Cancel.

interface FormEndProps {
  error: string;
  busy: boolean;
  save: string;
  close: () => void;
}

export function FormEnd({ error, busy, save, close }: FormEndProps) {
  return (
    <>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      <div className="consign-buttons">
        <button className="btn" type="submit" disabled={busy}>
          {save}
        </button>
        <button className="btn2" type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </>
  );
}
