import { ProjectView } from "@/project";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ProjectView id={(await params).id} />;
}
