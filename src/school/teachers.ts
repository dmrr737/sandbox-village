/** 科任老師的設定：長相、上課氣氛、會發生的事 */

export type ClassEvent = 'tablet' | 'recorder' | 'rowdy' | 'screen' | 'interact' | 'timer';

export interface TeacherProfile {
  id: string;
  name: string;
  subjects: string[];
  sex: 'M' | 'F';
  skin: 'light' | 'dark' | 'brown';
  height: '矮' | '中' | '高';
  build: '瘦' | '中' | '胖' | '壯';
  /** 學生對這堂課的喜好：每堂課結束時心情的加減 */
  like: number;
  /** 搗蛋、睡覺的倍率 */
  misbehave: number;
  sleep: number;
  /** 抓包的倍率 */
  detect: number;
  /** 被抓包時罵得多兇（影響心情） */
  harsh: number;
  /** 學生舉手、回答的機率倍率 */
  interact: number;
  /** 這堂課會發生的事與每次檢查的機率 */
  events: Partial<Record<ClassEvent, number>>;
  /** 對特定學生的影響（專注、心情、搗蛋） */
  fans?: Record<string, number>;
  haters?: Record<string, number>;
  /** 罵人的台詞情境 */
  scoldKey?: string;
}

export const TEACHERS: TeacherProfile[] = [
  { id: 'T:英語', name: '英語老師', subjects: ['英語', '國際'], sex: 'F', skin: 'light', height: '中', build: '瘦', like: 4, misbehave: 0.6, sleep: 0.6, detect: 1, harsh: 0.8, interact: 1.3, events: { tablet: 0.05, timer: 0.05, interact: 0.18 }, fans: { '06': 1 } },
  { id: 'T:自然', name: '自然老師', subjects: ['自然'], sex: 'F', skin: 'light', height: '中', build: '胖', like: 2, misbehave: 0.9, sleep: 0.9, detect: 1.15, harsh: 1.5, interact: 1.4, events: { interact: 0.22 }, scoldKey: 'scoldLoud' },
  { id: 'T:社會', name: '社會老師', subjects: ['社會'], sex: 'F', skin: 'light', height: '高', build: '瘦', like: 3, misbehave: 0.8, sleep: 0.8, detect: 0.8, harsh: 0.4, interact: 1.8, events: { interact: 0.3 }, scoldKey: 'scoldGentle' },
  { id: 'T:音樂', name: '音樂老師', subjects: ['音樂'], sex: 'M', skin: 'light', height: '高', build: '中', like: 2, misbehave: 0.9, sleep: 0.8, detect: 1, harsh: 1, interact: 1.1, events: { recorder: 0.06, interact: 0.12 } },
  { id: 'T:美勞', name: '美勞老師', subjects: ['美勞'], sex: 'F', skin: 'light', height: '矮', build: '瘦', like: -4, misbehave: 2.2, sleep: 2, detect: 0.7, harsh: 0.8, interact: 0.4, events: { rowdy: 0.05 } },
  { id: 'T:本土', name: '本土老師', subjects: ['本土'], sex: 'F', skin: 'light', height: '矮', build: '瘦', like: -5, misbehave: 2.2, sleep: 2.2, detect: 0.7, harsh: 0.8, interact: 0.4, events: { rowdy: 0.06 }, haters: { '17': 1 } },
  { id: 'T:體育', name: '體育老師', subjects: ['體育'], sex: 'M', skin: 'dark', height: '高', build: '壯', like: 2, misbehave: 0.1, sleep: 0.1, detect: 1.6, harsh: 1.6, interact: 0.5, events: {}, scoldKey: 'scoldLoud' },
  { id: 'T:手球', name: '手球教練', subjects: [], sex: 'F', skin: 'light', height: '高', build: '瘦', like: 0, misbehave: 1, sleep: 1, detect: 1, harsh: 1, interact: 0, events: {} },
  { id: 'T:校長', name: '校長', subjects: [], sex: 'F', skin: 'brown', height: '高', build: '中', like: 0, misbehave: 0.5, sleep: 0.5, detect: 1.5, harsh: 1.2, interact: 0, events: {} },
  { id: 'T:課後', name: '課後班老師', subjects: [], sex: 'F', skin: 'light', height: '中', build: '中', like: 0, misbehave: 1, sleep: 1, detect: 1, harsh: 1.1, interact: 0, events: {} },
  { id: 'T:資訊', name: '資訊老師', subjects: ['資訊'], sex: 'F', skin: 'light', height: '中', build: '瘦', like: 4, misbehave: 0.7, sleep: 0.5, detect: 0.9, harsh: 0.8, interact: 0.3, events: { screen: 0.035 } },
];

export const SPECIALIST_SUBJECTS = TEACHERS.flatMap((t) => t.subjects);
export const teacherFor = (subject: string | undefined) => (subject ? TEACHERS.find((t) => t.subjects.includes(subject)) : undefined);
export const teacherById = (id: string) => TEACHERS.find((t) => t.id === id);
