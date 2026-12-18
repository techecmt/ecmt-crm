import { NextRequest } from "next/server";

import { certRoute } from "@/lib/certificates/api";
import { getCertScope, listCertColleges, listCourses } from "@/lib/certificates/store";

export const dynamic = "force-dynamic";

/** Without collegeId: colleges and the caller's certificate access. With it: that college's courses. */
export async function GET(request: NextRequest) {
  const collegeId = request.nextUrl.searchParams.get("collegeId");
  return certRoute(async () => {
    if (collegeId) return { courses: await listCourses(collegeId) };
    const [scope, colleges] = await Promise.all([getCertScope(), listCertColleges()]);
    return { scope, colleges };
  })();
}
