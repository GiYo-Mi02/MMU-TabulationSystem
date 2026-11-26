export default function PageHeading({ title, description, children }) {
  return (
    <div className="page-heading" data-reveal>
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}
