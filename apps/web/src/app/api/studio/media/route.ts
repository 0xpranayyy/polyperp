import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { BlogError, uploadBlogImage } from '@/lib/server/blog';
import { noStore } from '@/lib/server/rewards/http';
import { RewardsError } from '@/lib/server/rewards/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try {
    const contentType = req.headers.get('content-type')?.split(';', 1)[0].trim() ?? '';
    const declaredLength = Number(req.headers.get('content-length'));
    if (!Number.isSafeInteger(declaredLength) || declaredLength < 1 || declaredLength > 4 * 1024 * 1024) {
      return NextResponse.json({ error: 'invalid_image_size' }, { status: 413, headers: noStore });
    }
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.byteLength !== declaredLength) return NextResponse.json({ error: 'invalid_image_size' }, { status: 413, headers: noStore });
    const publicUrl = await uploadBlogImage(process.env, contentType, bytes);
    return NextResponse.json({ publicUrl }, { headers: noStore });
  } catch (error) {
    if (error instanceof BlogError) return NextResponse.json({ error: error.code }, { status: error.status, headers: noStore });
    if (error instanceof RewardsError) return NextResponse.json({ error: error.code }, { status: error.status, headers: noStore });
    return NextResponse.json({ error: 'upload_unavailable' }, { status: 503, headers: noStore });
  }
}
