type Props = {
  years: number[];
  value: number | 'all';
  onChange: (next: number | 'all') => void;
};

export function YearFilter({ years, value, onChange }: Props) {
  return (
    <div className="year-filter" role="group" aria-label="Фильтр по годам">
      <button
        type="button"
        className={value === 'all' ? 'btn primary' : 'btn ghost'}
        onClick={() => onChange('all')}
      >
        Все годы
      </button>
      {years.map((year) => (
        <button
          key={year}
          type="button"
          className={value === year ? 'btn primary' : 'btn ghost'}
          onClick={() => onChange(year)}
        >
          {year}
        </button>
      ))}
    </div>
  );
}
