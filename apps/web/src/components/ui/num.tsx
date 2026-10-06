import clsx from 'clsx';

export function Num({ children, className, as: Tag = 'span' }: {
  children: React.ReactNode;
  className?: string;
  as?: 'span' | 'p' | 'time';
}) {
  return <Tag className={clsx('font-data tabular-nums', className)}>{children}</Tag>;
}
