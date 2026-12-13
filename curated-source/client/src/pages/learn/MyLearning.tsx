import { Link } from 'react-router-dom';
import { Page } from '../../components/Layout';
import { Empty, Spinner } from '../../components/ui';
import { useApi, useDocumentTitle } from '../../lib/hooks';
import type { Course } from '../../lib/types';
import { CourseCard } from './LearnersHub';

export default function MyLearning() {
  useDocumentTitle('My courses');
  const { data } = useApi<{ courses: Course[] }>('/learn/enrolments/mine');
  return (
    <Page className="py-12">
      <div className="eyebrow mb-3">Learner’s Hub</div>
      <h1 className="mb-10 text-5xl">My courses</h1>
      {!data ? <Spinner /> : data.courses.length ? (
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">{data.courses.map((c) => <CourseCard key={c.id} c={c} />)}</div>
      ) : (
        <Empty title="No courses yet"><Link to="/learn" className="text-gold">Browse the Learner’s Hub</Link></Empty>
      )}
    </Page>
  );
}
