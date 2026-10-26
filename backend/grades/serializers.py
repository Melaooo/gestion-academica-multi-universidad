from decimal import Decimal

from rest_framework import serializers

from .models import EVALUATION_NAME_TAKEN, Evaluation
from .services import FULL_WEIGHT

WEIGHT_NEEDS_ONE = 'Al menos una evaluación debe tener ponderación.'
WEIGHTS_MUST_SUM_100 = 'Las ponderaciones deben sumar 100 %; ahora suman {total} %.'
WEIGHTS_UNKNOWN_EVALUATION = 'La evaluación {pk} no es de esta sección.'
WEIGHTS_REPEATED_EVALUATION = 'La evaluación {pk} viene más de una vez.'
WEIGHTS_MISSING_EVALUATION = 'Falta la ponderación de «{name}»: envíala o déjala en blanco.'


class EvaluationSerializer(serializers.ModelSerializer):
    """
    Crea o edita una evaluación (E6-01 y E6-03): nombre y fecha. La sección viene del contexto
    (`context={'section': ...}`). La ponderación no se edita aquí sino para toda la sección a la
    vez (E6-05), porque solo es válida si las ponderaciones suman 100 %.
    """

    class Meta:
        model = Evaluation
        fields = ['name', 'date']

    def validate_name(self, value):
        name = value.strip()
        if not name:
            raise serializers.ValidationError(self.fields['name'].error_messages['blank'])
        taken = self.context['section'].evaluations.filter(name__iexact=name)
        if self.instance is not None:
            taken = taken.exclude(pk=self.instance.pk)
        if taken.exists():
            raise serializers.ValidationError(EVALUATION_NAME_TAKEN)
        return name


class WeightItemSerializer(serializers.Serializer):
    evaluation = serializers.IntegerField()
    weight = serializers.DecimalField(
        max_digits=5, decimal_places=2, min_value=Decimal('0.01'), max_value=FULL_WEIGHT, allow_null=True
    )


class WeightsSerializer(serializers.Serializer):
    """
    Ponderaciones de todas las evaluaciones de una sección (E6-05). Cada evaluación de la
    sección debe venir una vez, con su porcentaje o con `null` si no entra al promedio, y los
    porcentajes deben sumar exactamente 100 %. Las evaluaciones de la sección vienen del
    contexto (`context={'evaluations': ...}`).
    """

    weights = WeightItemSerializer(many=True)

    def validate_weights(self, items):
        evaluations = {e.pk: e for e in self.context['evaluations']}
        seen = set()
        for item in items:
            pk = item['evaluation']
            if pk not in evaluations:
                raise serializers.ValidationError(WEIGHTS_UNKNOWN_EVALUATION.format(pk=pk))
            if pk in seen:
                raise serializers.ValidationError(WEIGHTS_REPEATED_EVALUATION.format(pk=pk))
            seen.add(pk)
        for pk, evaluation in evaluations.items():
            if pk not in seen:
                raise serializers.ValidationError(WEIGHTS_MISSING_EVALUATION.format(name=evaluation.name))

        weighted = [item['weight'] for item in items if item['weight'] is not None]
        if not weighted:
            raise serializers.ValidationError(WEIGHT_NEEDS_ONE)
        total = sum(weighted, Decimal(0))
        if total != FULL_WEIGHT:
            raise serializers.ValidationError(WEIGHTS_MUST_SUM_100.format(total=total))
        return items


def evaluation_data(evaluation):
    """Una evaluación como la muestra la estructura de calificaciones (E6-02)."""
    return {
        'id': evaluation.pk,
        'name': evaluation.name,
        'date': evaluation.date,
        'weight': None if evaluation.weight is None else str(evaluation.weight),
    }
