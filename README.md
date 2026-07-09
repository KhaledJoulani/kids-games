# Real animal sound files go here

Drop recordings into this folder using these exact filenames (any of
.mp3 / .ogg / .wav / .m4a works — just update the extension in
SOUND_FILES inside index.html to match what you use):

- cat.mp3     (القطة - meow)
- dog.mp3     (الكلب - bark)
- cow.mp3     (البقرة - moo)
- lion.mp3    (الأسد - roar)
- duck.mp3    (البطة - quack)
- sheep.mp3   (الخروف - baa)
- horse.mp3   (الحصان - neigh)
- hen.mp3     (الدجاجة - cluck)
- rabbit.mp3  (الأرنب)
- fish.mp3    (السمكة)
- parrot.mp3  (الببغاء)

Then in index.html, find the SOUND_FILES object near the top of the
<script> section and set the path for each animal you've added, e.g.:

    const SOUND_FILES = {
      cat: 'sounds/cat.mp3',
      dog: 'sounds/dog.mp3',
      ...
    };

Any animal left as '' will keep using the built-in synthesized sound —
so you can replace them gradually, one at a time, without breaking
anything.

Keep each clip short (under ~2 seconds) so it feels snappy for a
4-year-old tapping through the game.
