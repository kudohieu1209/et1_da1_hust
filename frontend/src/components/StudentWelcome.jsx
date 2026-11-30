import { getMascot } from '../mascots';
import useMascot from '../useMascot';
import StudentGreetingFrames from './StudentGreetingFrames';
import './StudentWelcome.css';

export default function StudentWelcome({ language = 'vi', studentName = '', mascotId, playbackRate = 1 }) {
  const { mascot: selected } = useMascot();
  const mascot = mascotId ? getMascot(mascotId) : selected;
  const cleanName = String(studentName || '').trim();
  const promptText =
    language === 'vi'
      ? cleanName
        ? `Chào ${cleanName}, kỳ tới bạn định đăng ký môn gì?`
        : 'Chào bạn, kỳ tới bạn định đăng ký môn gì?'
      : cleanName
        ? `Hi ${cleanName}, which courses are you planning for next term?`
        : 'Hi there, which courses are you planning for next term?';

  return (
    <div className="student-welcome-stack">
      <StudentGreetingFrames key={mascot.id} mascot={mascot} language={language} playbackRate={playbackRate} />
      <p className="student-welcome__prompt">{promptText}</p>
    </div>
  );
}
