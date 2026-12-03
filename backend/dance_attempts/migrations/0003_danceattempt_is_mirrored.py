from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('dance_attempts', '0002_attempt_processing_fields'),
    ]

    operations = [
        migrations.AddField(
            model_name='danceattempt',
            name='is_mirrored',
            field=models.BooleanField(default=False),
        ),
    ]
