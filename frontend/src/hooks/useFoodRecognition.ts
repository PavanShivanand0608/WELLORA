import { useMutation } from '@tanstack/react-query'
import { recognizeFoodImage } from '../api/recognition'

export function useFoodRecognition() {
  return useMutation({ mutationFn: recognizeFoodImage })
}
