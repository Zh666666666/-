export function SampleId({ value }: { value?: string | null }) {
  const id = value || "--------";
  return (
    <>
      <span className="md:hidden">{id}</span>
      <span className="hidden md:inline" title={id}>…{id.slice(-8)}</span>
    </>
  );
}
