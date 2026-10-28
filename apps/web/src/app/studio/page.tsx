import type { Metadata } from 'next';
import { BlogStudio } from '@/components/blog/blog-studio';
import { PRIVATE_PAGE } from '@/lib/seo';

export const metadata: Metadata = { ...PRIVATE_PAGE, title: 'Publishing studio | PerpsX' };

export default function StudioPage() { return <BlogStudio />; }
