import { onBeforeUnmount, type Ref } from 'vue';

export function useClassAnimation(element: Ref<Element | null>, className: string, duration: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  onBeforeUnmount(() => clearTimeout(timer));

  return () => {
    const target = element.value;
    if (!target) return;
    target.classList.remove(className);
    void target.getBoundingClientRect();
    target.classList.add(className);
    clearTimeout(timer);
    timer = setTimeout(() => target.classList.remove(className), duration);
  };
}
